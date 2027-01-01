-- Account deletion must not interleave with writes by the same user, or it would leave rows behind.
-- Writers share-lock the profile; delete_account_data takes it exclusively.
create function app.hold_user(p_user uuid) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from app.profiles where id = p_user and status = 'ACTIVE' for share;
  if not found then perform app.fail('UNAUTHORIZED', '인증이 필요합니다.'); end if;
end $$;
revoke execute on function app.hold_user(uuid) from public, anon, authenticated;

create or replace function public.create_group(p_name text, p_max_members int, p_initial_topic text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid(); g bigint; code text; b bytea; topic text := nullif(trim(p_initial_topic), '');
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  perform app.hold_user(v);
  perform app.check_group_input(p_name, p_max_members);
  if char_length(topic) > 120 then perform app.fail('BAD_REQUEST', '주제는 120자까지 쓸 수 있습니다.'); end if;
  loop
    -- Bytes 6 and 8 of a v4 UUID hold fixed version bits, so skip them.
    b := uuid_send(gen_random_uuid());
    select string_agg(substr(alphabet, 1 + get_byte(b, i) % 32, 1), '') into code from unnest(array[0,1,2,3,4,5,10,11]) i;
    insert into app.groups (name, invite_code, max_members) values (trim(p_name), code, p_max_members)
      on conflict (invite_code) do nothing returning id into g;
    exit when g is not null;
  end loop;
  insert into app.members (group_id, user_id, role) values (g, v, 'OWNER');
  if topic is not null then
    insert into app.daily_topics (group_id, topic_date, text) values (g, app.today(), topic);
  else
    perform app.ensure_topic(g, app.today());
  end if;
  return app.group_json(g, v);
end $$;

create or replace function public.join_group(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid(); g app.groups;
begin
  perform app.hold_user(v);
  select * into g from app.groups where invite_code = upper(trim(p_code)) for update;
  if not found then perform app.fail('NOT_FOUND', '초대코드를 찾을 수 없습니다.'); end if;
  if not app.is_member(g.id, v) then
    if (select count(*) from app.members where group_id = g.id) >= g.max_members then
      perform app.fail('GROUP_FULL', '그룹 최대 인원을 초과했습니다.');
    end if;
    insert into app.members (group_id, user_id, role) values (g.id, v,
      case when exists (select 1 from app.members where group_id = g.id and role = 'OWNER') then 'MEMBER' else 'OWNER' end);
  end if;
  perform app.ensure_topic(g.id, app.today());
  return app.group_json(g.id, v);
end $$;

create or replace function public.submit_drawing(p_group bigint, p_topic bigint, p_image_path text, p_stroke_path text default null,
  p_share_process boolean default false, p_revision int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_member(p_group); t app.daily_topics := app.ensure_topic(p_group, app.today()); d app.drawings;
begin
  perform app.hold_user(v);
  if p_topic is distinct from t.id then perform app.fail('DRAWING_LOCKED', '날짜가 바뀌어 이 주제에는 더 이상 저장할 수 없습니다.'); end if;
  perform app.require_upload('drawings', p_image_path, v, p_group);
  if p_stroke_path is not null then perform app.require_upload('strokes', p_stroke_path, v, p_group); end if;
  if p_revision is null then
    insert into app.drawings (group_id, topic_id, user_id, image_path, stroke_path, share_process)
      values (p_group, t.id, v, p_image_path, p_stroke_path, coalesce(p_share_process, false) and p_stroke_path is not null)
      on conflict (topic_id, user_id) do nothing returning * into d;
    if d.id is null then perform app.fail('DRAWING_ALREADY_SUBMITTED', '이미 그림을 제출했습니다.'); end if;
    perform app.notify(m.user_id, p_group, 'DRAWING_UPLOADED', g.name, p.nickname || '님이 오늘 그림을 올렸어요.', 'DRAWING', d.id)
      from app.members m join app.groups g on g.id = m.group_id join app.profiles p on p.id = v
      where m.group_id = p_group and m.user_id <> v
        and exists (select 1 from app.drawings x where x.topic_id = t.id and x.user_id = m.user_id);
  else
    update app.drawings set image_path = p_image_path, stroke_path = p_stroke_path, revision = revision + 1, updated_at = now(),
        share_process = coalesce(p_share_process, false) and p_stroke_path is not null
      where topic_id = t.id and user_id = v and revision = p_revision returning * into d;
    if d.id is null then perform app.fail('DRAWING_CONFLICT', '다른 곳에서 그림이 수정됐습니다. 새로 불러온 뒤 다시 저장해 주세요.'); end if;
  end if;
  return app.drawing_json(d, v);
end $$;

create or replace function public.send_message(p_group bigint, p_content text, p_drawing bigint default null, p_reply_to bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_member(p_group); m app.messages;
begin
  perform app.hold_user(v);
  if char_length(trim(coalesce(p_content, ''))) not between 1 and 1000 then
    perform app.fail('BAD_REQUEST', '메시지는 1~1000자로 입력해 주세요.');
  end if;
  if p_drawing is not null and p_reply_to is not null then perform app.fail('BAD_REQUEST', '한 번에 하나만 인용할 수 있습니다.'); end if;
  if p_drawing is not null and not (app.can_view_drawing(p_drawing, v)
    and exists (select 1 from app.drawings where id = p_drawing and group_id = p_group)) then
    perform app.fail('DRAWING_NOT_FOUND', '그림을 찾을 수 없습니다.');
  end if;
  if p_reply_to is not null and not exists (
    select 1 from app.messages where id = p_reply_to and group_id = p_group and deleted_at is null) then
    perform app.fail('CHAT_MESSAGE_NOT_FOUND', '채팅 메시지를 찾을 수 없습니다.');
  end if;
  insert into app.messages (group_id, user_id, content, drawing_id, reply_to_id)
    values (p_group, v, trim(p_content), p_drawing, p_reply_to) returning * into m;
  perform app.notify(x.user_id, p_group, 'CHAT', g.name, p.nickname || '님의 새 메시지', 'CHAT', m.id)
    from app.members x join app.groups g on g.id = x.group_id join app.profiles p on p.id = v
    where x.group_id = p_group and x.user_id <> v;
  return app.message_json(m, v);
end $$;

create or replace function public.suggest_topic(p_group bigint, p_target date, p_text text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_member(p_group); r bigint;
begin
  perform app.hold_user(v);
  perform app.check_target(p_target);
  insert into app.suggestions (group_id, user_id, target_date, text) values (p_group, v, p_target, app.check_topic_text(p_text))
    on conflict do nothing returning id into r;
  if r is null then perform app.fail('TOPIC_ALREADY_EXISTS', '이미 해당 날짜에 주제를 제안했습니다.'); end if;
  return r;
end $$;

create or replace function public.vote_topic(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare s app.suggestions; v uuid := app.uid();
begin
  perform app.hold_user(v);
  select * into s from app.suggestions where id = p_id for share;
  if not found or not app.is_member(s.group_id, v) then perform app.fail('NOT_FOUND', '주제 후보를 찾을 수 없습니다.'); end if;
  perform app.check_target(s.target_date);
  insert into app.votes (group_id, user_id, target_date, suggestion_id) values (s.group_id, v, s.target_date, s.id)
    on conflict (group_id, user_id, target_date) do update set suggestion_id = excluded.suggestion_id;
end $$;

create or replace function public.set_avatar(p_path text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid();
begin
  perform app.hold_user(v);
  if p_path is not null then perform app.require_upload('avatars', p_path, v, null); end if;
  update app.profiles set avatar_path = p_path where id = v;
end $$;

create or replace function public.delete_account_data(p_user uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare m app.members; next_owner uuid;
begin
  perform 1 from app.profiles where id = p_user for update;
  if not found then return false; end if;
  for m in select * from app.members where user_id = p_user order by group_id loop
    perform app.lock_group(m.group_id);
    delete from app.members where group_id = m.group_id and user_id = p_user;
    if not exists (select 1 from app.members where group_id = m.group_id) then
      delete from app.groups where id = m.group_id;
    elsif not exists (select 1 from app.members where group_id = m.group_id and role = 'OWNER') then
      select user_id into next_owner from app.members where group_id = m.group_id order by joined_at, user_id limit 1;
      update app.members set role = 'OWNER' where group_id = m.group_id and user_id = next_owner;
    end if;
  end loop;
  delete from app.drawings where user_id = p_user;
  delete from app.notifications where user_id = p_user;
  update app.messages set reply_to_id = null where reply_to_id in (select id from app.messages where user_id = p_user);
  update app.messages set deleted_at = now() where user_id = p_user and deleted_at is null;
  update app.profiles set status = 'DELETED', deleted_at = coalesce(deleted_at, now()), nickname = '탈퇴한 사용자', avatar_path = null
    where id = p_user;
  return true;
end $$;

-- Lets the author hide or show the drawing process at any time, also after the day is locked.
create function public.set_share_process(p_drawing bigint, p_share boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid();
begin
  update app.drawings set share_process = coalesce(p_share, false)
    where id = p_drawing and user_id = v and stroke_path is not null;
  if not found then perform app.fail('DRAWING_NOT_FOUND', '그림을 찾을 수 없습니다.'); end if;
end $$;
revoke execute on function public.set_share_process(bigint, boolean) from public, anon, service_role;
grant execute on function public.set_share_process(bigint, boolean) to authenticated;

-- Attaching a file and collecting orphans must never judge the same file at once:
-- only uploads younger than 12 hours can be attached, only those older than a day are collected.
create or replace function app.require_upload(p_bucket text, p_path text, p_user uuid, p_group bigint) returns void
language plpgsql set search_path = '' as $$
begin
  if not app.path_ok(p_bucket, p_path, p_user, p_group)
    or not exists (select 1 from storage.objects
      where bucket_id = p_bucket and name = p_path and created_at > now() - interval '12 hours')
    or exists (select 1 from app.file_deletions where bucket = p_bucket and path = p_path) then
    perform app.fail('BAD_REQUEST', '업로드한 파일을 찾을 수 없습니다.');
  end if;
end $$;

create or replace function public.next_file_deletions() returns table (bucket text, path text)
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.file_deletions (bucket, path)
    select o.bucket_id, o.name from storage.objects o
    where o.bucket_id in ('drawings', 'strokes', 'avatars') and o.created_at < now() - interval '1 day'
    on conflict do nothing;
  -- Whatever put a row here, a file still in use is never handed out.
  delete from app.file_deletions f
    where exists (select 1 from app.drawings d where f.path in (d.image_path, d.stroke_path))
      or exists (select 1 from app.profiles p where p.avatar_path = f.path);
  return query select f.bucket, f.path from app.file_deletions f order by f.queued_at limit 500;
end $$;
