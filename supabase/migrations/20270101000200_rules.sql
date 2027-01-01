-- Internal helpers. None of these are callable by clients except the two policy checks granted at the end.
create function app.today() returns date language sql stable set search_path = ''
as $$ select (now() at time zone 'Asia/Seoul')::date $$;

create function app.fail(p_code text, p_message text) returns void language plpgsql set search_path = ''
as $$ begin raise exception using errcode = 'P0001', message = p_message, detail = p_code; end $$;

create function app.uid() returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null or not exists (select 1 from app.profiles where id = v and status = 'ACTIVE') then
    perform app.fail('UNAUTHORIZED', '인증이 필요합니다.');
  end if;
  return v;
end $$;

create function app.is_member(p_group bigint, p_user uuid) returns boolean language sql stable set search_path = ''
as $$ select exists (select 1 from app.members where group_id = p_group and user_id = p_user) $$;

create function app.require_member(p_group bigint) returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := app.uid();
begin
  if not app.is_member(p_group, v) then perform app.fail('NOT_GROUP_MEMBER', '그룹 멤버만 접근할 수 있습니다.'); end if;
  return v;
end $$;

-- Serialises membership changes so capacity and ownership cannot race.
create function app.lock_group(p_group bigint) returns app.groups language plpgsql set search_path = '' as $$
declare g app.groups;
begin
  select * into g from app.groups where id = p_group for update;
  if not found then perform app.fail('NOT_FOUND', '그룹을 찾을 수 없습니다.'); end if;
  return g;
end $$;

create function app.require_owner(p_group bigint) returns uuid language plpgsql set search_path = '' as $$
declare v uuid;
begin
  perform app.lock_group(p_group);
  v := app.require_member(p_group);
  if not exists (select 1 from app.members where group_id = p_group and user_id = v and role = 'OWNER') then
    perform app.fail('FORBIDDEN', '방장만 할 수 있습니다.');
  end if;
  return v;
end $$;

create function app.ensure_topic(p_group bigint, p_date date) returns app.daily_topics language plpgsql set search_path = '' as $$
declare t app.daily_topics; s app.suggestions;
  defaults text[] := array['작은 행성 위의 집', '비 오는 날의 친구', '가장 좋아하는 간식', '미래의 내 방', '이상한 동물'];
begin
  select * into t from app.daily_topics where group_id = p_group and topic_date = p_date;
  if found then return t; end if;
  select c.* into s from app.suggestions c
    where c.group_id = p_group and c.target_date = p_date
    order by (select count(*) from app.votes v where v.suggestion_id = c.id) desc, random() limit 1;
  insert into app.daily_topics (group_id, topic_date, text, suggestion_id)
    values (p_group, p_date, coalesce(s.text, defaults[1 + floor(random() * 5)::int]), s.id)
    on conflict (group_id, topic_date) do nothing;
  select * into t from app.daily_topics where group_id = p_group and topic_date = p_date;
  return t;
end $$;

-- The one rule deciding who may see a drawing: feed, quotes, storage and playback all use it.
create function app.can_view_drawing(p_drawing bigint, p_user uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from app.drawings d join app.daily_topics t on t.id = d.topic_id
    where d.id = p_drawing and app.is_member(d.group_id, p_user)
      and (d.user_id = p_user or t.topic_date < app.today()
        or exists (select 1 from app.drawings mine where mine.topic_id = d.topic_id and mine.user_id = p_user)))
$$;

create function app.can_view_object(p_bucket text, p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_bucket
    when 'drawings' then exists (
      select 1 from app.drawings d where d.image_path = p_path and app.can_view_drawing(d.id, auth.uid()))
    when 'strokes' then exists (
      select 1 from app.drawings d where d.stroke_path = p_path
        and (d.user_id = auth.uid() or d.share_process) and app.can_view_drawing(d.id, auth.uid()))
    when 'avatars' then exists (
      select 1 from app.profiles p where p.avatar_path = p_path and (p.id = auth.uid() or exists (
        select 1 from app.members a join app.members b using (group_id)
        where a.user_id = auth.uid() and b.user_id = p.id)))
    else false end
$$;

create function app.path_ok(p_bucket text, p_path text, p_user uuid, p_group bigint) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(case p_bucket
    when 'drawings' then p_path ~ ('^' || p_group || '/' || p_user || '/[0-9a-f-]{36}\.(webp|png)$')
    when 'strokes' then p_path ~ ('^' || p_group || '/' || p_user || '/[0-9a-f-]{36}\.json\.gz$')
    when 'avatars' then p_path ~ ('^' || p_user || '/[0-9a-f-]{36}\.(webp|png|jpg)$')
    else false end, false)
$$;

create function app.can_upload_object(p_bucket text, p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from app.profiles where id = auth.uid() and status = 'ACTIVE') then false
    when p_bucket = 'avatars' then app.path_ok(p_bucket, p_path, auth.uid(), null)
    when p_bucket in ('drawings', 'strokes') then exists (
      select 1 from app.members m where m.user_id = auth.uid() and app.path_ok(p_bucket, p_path, m.user_id, m.group_id))
    else false end
$$;

create function app.can_join_topic(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.members m where m.user_id = auth.uid() and p_topic = 'group:' || m.group_id)
$$;

create function app.require_upload(p_bucket text, p_path text, p_user uuid, p_group bigint) returns void
language plpgsql set search_path = '' as $$
begin
  if not app.path_ok(p_bucket, p_path, p_user, p_group)
    or not exists (select 1 from storage.objects where bucket_id = p_bucket and name = p_path)
    or exists (select 1 from app.file_deletions where bucket = p_bucket and path = p_path) then
    perform app.fail('BAD_REQUEST', '업로드한 파일을 찾을 수 없습니다.');
  end if;
end $$;

create function app.notify(p_user uuid, p_group bigint, p_type text, p_title text, p_message text, p_target text, p_target_id bigint)
returns void language sql set search_path = '' as $$
  insert into app.notifications (user_id, group_id, type, title, message, target_type, target_id)
  select p.id, p_group, p_type, p_title, p_message, p_target, p_target_id
  from app.profiles p join app.members m on m.user_id = p.id and m.group_id = p_group
  where p.id = p_user and p.status = 'ACTIVE' and p.notifications_enabled and m.notifications_enabled
$$;

create function app.on_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare n text := left(trim(coalesce(new.raw_user_meta_data ->> 'nickname', '')), 40);
begin
  insert into app.profiles (id, nickname) values (new.id, case when char_length(n) >= 2 then n else '새 친구' end);
  return new;
end $$;
-- The auth schema is shared with another app. Only accounts our server created carry this app_metadata flag.
create trigger drawlog_signup after insert on auth.users for each row
  when (new.raw_app_meta_data ->> 'app' = 'drawlog') execute function app.on_signup();

create function app.queue_drawing_files() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or new.image_path <> old.image_path then
    insert into app.file_deletions (bucket, path) values ('drawings', old.image_path) on conflict do nothing;
  end if;
  if old.stroke_path is not null and (tg_op = 'DELETE' or new.stroke_path is distinct from old.stroke_path) then
    insert into app.file_deletions (bucket, path) values ('strokes', old.stroke_path) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger drawing_files after update or delete on app.drawings for each row execute function app.queue_drawing_files();

create function app.queue_avatar_file() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.avatar_path is not null and new.avatar_path is distinct from old.avatar_path then
    insert into app.file_deletions (bucket, path) values ('avatars', old.avatar_path) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger avatar_files after update on app.profiles for each row execute function app.queue_avatar_file();

-- Broadcast only says what changed. Clients refetch through RPCs, so locked content never goes over the channel.
create function app.broadcast_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare g bigint := case when tg_op = 'DELETE' then old.group_id else new.group_id end;
begin
  perform realtime.send(jsonb_build_object('kind', tg_argv[0]), 'changed', 'group:' || g, true);
  return null;
end $$;
create trigger messages_changed after insert or update on app.messages for each row execute function app.broadcast_change('chat');
create trigger drawings_changed after insert or update on app.drawings for each row execute function app.broadcast_change('feed');
create trigger members_changed after insert or update or delete on app.members for each row execute function app.broadcast_change('members');

create function app.run_midnight() returns void language sql set search_path = ''
as $$ select app.ensure_topic(id, app.today()) from app.groups $$;

create function app.run_noon() returns void language sql set search_path = '' as $$
  select app.notify(m.user_id, g.id, 'DRAWING_REMINDER', '오늘 그림을 남겨볼까요?', g.name || '의 오늘 그림이 아직 비어 있어요.', 'GROUP', g.id)
  from app.groups g join app.members m on m.group_id = g.id
  where not exists (select 1 from app.drawings d join app.daily_topics t on t.id = d.topic_id
    where t.group_id = g.id and t.topic_date = app.today() and d.user_id = m.user_id)
$$;

create function app.run_night() returns void language sql set search_path = '' as $$
  select app.notify(m.user_id, g.id, 'TOPIC_VOTE_REMINDER', '내일 주제 투표 마감 전이에요.', g.name || '에서 내일 주제를 골라주세요.', 'GROUP', g.id)
  from app.groups g join app.members m on m.group_id = g.id
  where exists (select 1 from app.suggestions s where s.group_id = g.id and s.target_date = app.today() + 1)
    and not exists (select 1 from app.votes v where v.group_id = g.id and v.user_id = m.user_id and v.target_date = app.today() + 1)
$$;

revoke execute on all functions in schema app from public, anon, authenticated;
grant usage on schema app to authenticated;
grant execute on function app.can_view_object(text, text), app.can_upload_object(text, text), app.can_join_topic(text) to authenticated;

create policy drawlog_read on storage.objects for select to authenticated
  using (bucket_id in ('drawings', 'strokes', 'avatars') and app.can_view_object(bucket_id, name));
create policy drawlog_upload on storage.objects for insert to authenticated
  with check (bucket_id in ('drawings', 'strokes', 'avatars') and app.can_upload_object(bucket_id, name));
create policy drawlog_listen on realtime.messages for select to authenticated
  using (app.can_join_topic((select realtime.topic())));
