-- Public RPCs. Each one is SECURITY DEFINER and starts by checking the caller.
create function app.member_json(m app.members) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('userId', p.id, 'nickname', p.nickname, 'avatarPath', p.avatar_path, 'role', m.role, 'joinedAt', m.joined_at)
  from app.profiles p where p.id = m.user_id
$$;

create function app.drawing_json(d app.drawings, p_user uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'userId', d.user_id, 'topicId', d.topic_id, 'imagePath', d.image_path, 'revision', d.revision,
    'shareProcess', d.share_process, 'strokePath', case when d.user_id = p_user or d.share_process then d.stroke_path end,
    'submittedAt', d.submitted_at, 'updatedAt', d.updated_at)
$$;

create function app.group_json(p_group bigint, p_user uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', g.id, 'name', g.name, 'inviteCode', g.invite_code, 'maxMembers', g.max_members,
    'owner', exists (select 1 from app.members where group_id = g.id and user_id = p_user and role = 'OWNER'),
    'members', (select jsonb_agg(app.member_json(m) order by m.joined_at, m.user_id) from app.members m where m.group_id = g.id),
    'today', (select jsonb_build_object('date', t.topic_date, 'topic', t.text,
        'submitted', exists (select 1 from app.drawings d where d.topic_id = t.id and d.user_id = p_user),
        'submittedCount', (select count(*) from app.drawings d where d.topic_id = t.id and app.is_member(g.id, d.user_id)),
        'previews', (select coalesce(jsonb_agg(x.image_path), '[]') from (
          select d.image_path from app.drawings d where d.topic_id = t.id and app.is_member(g.id, d.user_id)
            and app.can_view_drawing(d.id, p_user) order by d.submitted_at limit 3) x))
      from app.daily_topics t where t.group_id = g.id and t.topic_date = app.today()))
  from app.groups g where g.id = p_group
$$;

create function public.get_me() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid();
begin
  return (select jsonb_build_object('id', p.id, 'nickname', p.nickname, 'avatarPath', p.avatar_path, 'today', app.today(),
    'unreadCount', (select count(*) from app.notifications n where n.user_id = v and n.read_at is null))
    from app.profiles p where p.id = v);
end $$;

create function public.update_nickname(p_nickname text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid();
begin
  if char_length(trim(coalesce(p_nickname, ''))) not between 2 and 40 then
    perform app.fail('BAD_REQUEST', '닉네임은 2~40자로 입력해 주세요.');
  end if;
  update app.profiles set nickname = trim(p_nickname) where id = v;
end $$;

create function public.set_avatar(p_path text) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid();
begin
  if p_path is not null then perform app.require_upload('avatars', p_path, v, null); end if;
  update app.profiles set avatar_path = p_path where id = v;
end $$;

create function public.list_groups() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid();
begin
  perform app.ensure_topic(group_id, app.today()) from app.members where user_id = v;
  return (select coalesce(jsonb_agg(app.group_json(group_id, v) order by joined_at), '[]') from app.members where user_id = v);
end $$;

create function public.get_group(p_group bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_member(p_group);
begin
  perform app.ensure_topic(p_group, app.today());
  return app.group_json(p_group, v);
end $$;

create function app.check_group_input(p_name text, p_max int) returns void language plpgsql set search_path = '' as $$
begin
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 80 then
    perform app.fail('BAD_REQUEST', '그룹 이름은 2~80자로 입력해 주세요.');
  end if;
  if p_max is null or p_max not between 2 and 12 then
    perform app.fail('BAD_REQUEST', '그룹 최대 인원은 2~12명입니다.');
  end if;
end $$;

create function public.create_group(p_name text, p_max_members int, p_initial_topic text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid(); g bigint; code text; b bytea; topic text := nullif(trim(p_initial_topic), '');
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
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

create function public.join_group(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid(); g app.groups;
begin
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

create function public.update_group(p_group bigint, p_name text, p_max_members int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_owner(p_group);
begin
  perform app.check_group_input(p_name, p_max_members);
  if p_max_members < (select count(*) from app.members where group_id = p_group) then
    perform app.fail('BAD_REQUEST', '현재 멤버 수보다 작은 최대 인원은 선택할 수 없습니다.');
  end if;
  update app.groups set name = trim(p_name), max_members = p_max_members where id = p_group;
  return app.group_json(p_group, v);
end $$;

create function public.transfer_owner(p_group bigint, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_owner(p_group);
begin
  if p_user = v then return; end if;
  if not app.is_member(p_group, p_user) then perform app.fail('NOT_GROUP_MEMBER', '그룹 멤버만 방장이 될 수 있습니다.'); end if;
  update app.members set role = 'MEMBER' where group_id = p_group and user_id = v;
  update app.members set role = 'OWNER' where group_id = p_group and user_id = p_user;
end $$;

create function public.leave_group(p_group bigint) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform app.lock_group(p_group);
  v := app.require_member(p_group);
  if (select role from app.members where group_id = p_group and user_id = v) = 'OWNER'
    and (select count(*) from app.members where group_id = p_group) > 1 then
    perform app.fail('OWNER_TRANSFER_REQUIRED', '방장을 먼저 위임해야 합니다.');
  end if;
  delete from app.members where group_id = p_group and user_id = v;
end $$;

create function public.remove_member(p_group bigint, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_owner(p_group);
begin
  if p_user = v then perform app.fail('FORBIDDEN', '방장은 내보낼 수 없습니다.'); end if;
  delete from app.members where group_id = p_group and user_id = p_user;
  if not found then perform app.fail('NOT_GROUP_MEMBER', '그룹 멤버가 아닙니다.'); end if;
end $$;

create function public.get_feed(p_group bigint, p_date date) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_member(p_group); t app.daily_topics; today date := app.today(); mine boolean; locked boolean;
begin
  if p_date is null or p_date > today then perform app.fail('BAD_REQUEST', '미래 날짜는 조회할 수 없습니다.'); end if;
  if p_date = today then t := app.ensure_topic(p_group, today);
  else select * into t from app.daily_topics where group_id = p_group and topic_date = p_date; end if;
  mine := exists (select 1 from app.drawings where topic_id = t.id and user_id = v);
  locked := p_date = today and not mine;
  return jsonb_build_object('date', p_date, 'today', today, 'submitted', mine, 'feedLocked', locked,
    'dailyTopic', case when p_date = today or exists (select 1 from app.drawings where topic_id = t.id)
      then jsonb_build_object('id', t.id, 'date', t.topic_date, 'text', t.text) end,
    'members', (select jsonb_agg(app.member_json(m) || jsonb_build_object('submitted', d.id is not null,
        'drawing', case when d.id is not null and app.can_view_drawing(d.id, v) then app.drawing_json(d, v) end)
        order by m.joined_at, m.user_id)
      from app.members m left join app.drawings d on d.topic_id = t.id and d.user_id = m.user_id where m.group_id = p_group));
end $$;

create function public.get_feed_dates(p_group bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_member(p_group);
  return (select coalesce(jsonb_agg(x.topic_date order by x.topic_date), '[]') from (
    select distinct t.topic_date from app.drawings d join app.daily_topics t on t.id = d.topic_id
    where d.group_id = p_group and t.topic_date <= app.today()) x);
end $$;

create function app.check_target(p_date date) returns void language plpgsql set search_path = '' as $$
begin
  if p_date is null or p_date <> app.today() + 1 then
    perform app.fail('BAD_REQUEST', '내일 주제만 제안하거나 투표할 수 있습니다.');
  end if;
end $$;

create function public.list_suggestions(p_group bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_member(p_group); target date := app.today() + 1;
begin
  return jsonb_build_object('targetDate', target,
    'myVote', (select suggestion_id from app.votes where group_id = p_group and user_id = v and target_date = target),
    'suggestions', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'userId', s.user_id, 'nickname', p.nickname, 'text', s.text,
        'voteCount', c.n, 'mine', s.user_id = v, 'editable', s.user_id = v and c.n = 0) order by s.created_at, s.id), '[]')
      from app.suggestions s join app.profiles p on p.id = s.user_id
      cross join lateral (select count(*) n from app.votes x where x.suggestion_id = s.id) c
      where s.group_id = p_group and s.target_date = target));
end $$;

create function app.check_topic_text(p_text text) returns text language plpgsql set search_path = '' as $$
begin
  if char_length(trim(coalesce(p_text, ''))) not between 1 and 120 then
    perform app.fail('BAD_REQUEST', '주제는 1~120자로 입력해 주세요.');
  end if;
  return trim(p_text);
end $$;

create function public.suggest_topic(p_group bigint, p_target date, p_text text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_member(p_group); r bigint;
begin
  perform app.check_target(p_target);
  insert into app.suggestions (group_id, user_id, target_date, text) values (p_group, v, p_target, app.check_topic_text(p_text))
    on conflict do nothing returning id into r;
  if r is null then perform app.fail('TOPIC_ALREADY_EXISTS', '이미 해당 날짜에 주제를 제안했습니다.'); end if;
  return r;
end $$;

-- Row lock makes "edit only while it has no votes" safe against a concurrent vote.
create function app.editable_suggestion(p_id bigint) returns bigint language plpgsql set search_path = '' as $$
declare s app.suggestions; v uuid := app.uid();
begin
  select * into s from app.suggestions where id = p_id and user_id = v for update;
  if not found or not app.is_member(s.group_id, v) then perform app.fail('NOT_FOUND', '주제 후보를 찾을 수 없습니다.'); end if;
  perform app.check_target(s.target_date);
  if exists (select 1 from app.votes where suggestion_id = p_id) then
    perform app.fail('TOPIC_LOCKED_BY_VOTE', '투표를 받은 주제는 수정하거나 삭제할 수 없습니다.');
  end if;
  return s.id;
end $$;

create function public.update_suggestion(p_id bigint, p_text text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.editable_suggestion(p_id);
  update app.suggestions set text = app.check_topic_text(p_text) where id = p_id;
end $$;

create function public.delete_suggestion(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.editable_suggestion(p_id);
  delete from app.suggestions where id = p_id;
end $$;

create function public.vote_topic(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare s app.suggestions; v uuid := app.uid();
begin
  select * into s from app.suggestions where id = p_id for share;
  if not found or not app.is_member(s.group_id, v) then perform app.fail('NOT_FOUND', '주제 후보를 찾을 수 없습니다.'); end if;
  perform app.check_target(s.target_date);
  insert into app.votes (group_id, user_id, target_date, suggestion_id) values (s.group_id, v, s.target_date, s.id)
    on conflict (group_id, user_id, target_date) do update set suggestion_id = excluded.suggestion_id;
end $$;

-- p_revision is null for a first submission and the revision being edited otherwise.
create function public.submit_drawing(p_group bigint, p_topic bigint, p_image_path text, p_stroke_path text default null,
  p_share_process boolean default false, p_revision int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_member(p_group); t app.daily_topics := app.ensure_topic(p_group, app.today()); d app.drawings;
begin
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

create function app.message_json(m app.messages, p_user uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'userId', m.user_id, 'nickname', p.nickname, 'avatarPath', p.avatar_path,
    'content', m.content, 'createdAt', m.created_at,
    'quote', (select jsonb_build_object('drawingId', d.id, 'nickname', a.nickname, 'topic', t.text, 'locked', not k.ok,
        'imagePath', case when k.ok then d.image_path end)
      from app.drawings d join app.profiles a on a.id = d.user_id join app.daily_topics t on t.id = d.topic_id
      cross join lateral (select app.can_view_drawing(d.id, p_user) ok) k where d.id = m.drawing_id),
    'replyTo', (select jsonb_build_object('id', r.id, 'nickname', a.nickname, 'content', r.content)
      from app.messages r join app.profiles a on a.id = r.user_id where r.id = m.reply_to_id and r.deleted_at is null))
  from app.profiles p where p.id = m.user_id
$$;

create function public.list_messages(p_group bigint, p_before bigint default null, p_size int default 50) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_member(p_group); n int := least(greatest(coalesce(p_size, 50), 1), 50); r jsonb; c int; lowest bigint;
begin
  select coalesce(jsonb_agg(app.message_json(x::app.messages, v) order by x.id), '[]'), count(*), min(x.id) into r, c, lowest from (
    select * from app.messages where group_id = p_group and deleted_at is null and (p_before is null or id < p_before)
    order by id desc limit n) x;
  return jsonb_build_object('messages', r, 'nextCursor', case when c = n then lowest end);
end $$;

create function public.send_message(p_group bigint, p_content text, p_drawing bigint default null, p_reply_to bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_member(p_group); m app.messages;
begin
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

create function public.delete_message(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid(); m app.messages;
begin
  select * into m from app.messages where id = p_id and deleted_at is null;
  if not found or not app.is_member(m.group_id, v) then perform app.fail('CHAT_MESSAGE_NOT_FOUND', '채팅 메시지를 찾을 수 없습니다.'); end if;
  if m.user_id <> v then perform app.fail('FORBIDDEN', '내 메시지만 삭제할 수 있습니다.'); end if;
  update app.messages set deleted_at = now() where id = p_id;
end $$;

create function public.list_notifications() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'groupId', n.group_id, 'type', n.type, 'title', n.title, 'message', n.message,
    'targetType', n.target_type, 'targetId', n.target_id, 'readAt', n.read_at, 'createdAt', n.created_at) order by n.id desc), '[]')
    from (select * from app.notifications where user_id = v order by id desc limit 50) n);
end $$;

create function public.read_notifications() returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid();
begin update app.notifications set read_at = now() where user_id = v and read_at is null; end $$;

create function public.get_notification_settings() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid();
begin
  return jsonb_build_object('allEnabled', (select notifications_enabled from app.profiles where id = v),
    'groups', (select coalesce(jsonb_agg(jsonb_build_object('groupId', g.id, 'groupName', g.name, 'enabled', m.notifications_enabled) order by m.joined_at), '[]')
      from app.members m join app.groups g on g.id = m.group_id where m.user_id = v));
end $$;

-- A null group changes the account-wide switch.
create function public.set_notifications(p_enabled boolean, p_group bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.uid();
begin
  if p_enabled is null then perform app.fail('BAD_REQUEST', '요청이 올바르지 않습니다.'); end if;
  if p_group is null then update app.profiles set notifications_enabled = p_enabled where id = v;
  else
    perform app.require_member(p_group);
    update app.members set notifications_enabled = p_enabled where group_id = p_group and user_id = v;
  end if;
end $$;

-- Service-role only: called by api/delete-account before it removes the auth user. Safe to repeat.
-- Returns false for accounts of the other app sharing this project, which must never be removed from here.
create function public.delete_account_data(p_user uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare m app.members; next_owner uuid;
begin
  if not exists (select 1 from app.profiles where id = p_user) then return false; end if;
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

-- Service-role only. Allows 10 sign-ups per address an hour.
create function public.allow_signup(p_key text) returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from app.signup_attempts where window_start < now() - interval '1 hour';
  insert into app.signup_attempts as a (key) values (p_key)
    on conflict (key) do update set hits = a.hits + 1 returning hits into n;
  return n <= 10;
end $$;

-- Service-role only. Adds uploads that were never attached (older than a day), then returns a batch to delete.
create function public.next_file_deletions() returns table (bucket text, path text) language plpgsql security definer set search_path = '' as $$
begin
  insert into app.file_deletions (bucket, path)
    select o.bucket_id, o.name from storage.objects o
    where o.bucket_id in ('drawings', 'strokes', 'avatars') and o.created_at < now() - interval '1 day'
      and not exists (select 1 from app.drawings d where o.name in (d.image_path, d.stroke_path))
      and not exists (select 1 from app.profiles p where p.avatar_path = o.name)
    on conflict do nothing;
  return query select f.bucket, f.path from app.file_deletions f order by f.queued_at limit 500;
end $$;

create function public.finish_file_deletions(p_bucket text, p_paths text[]) returns void language sql security definer set search_path = ''
as $$ delete from app.file_deletions where bucket = p_bucket and path = any (p_paths) $$;

revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.can_view_object(text, text), app.can_upload_object(text, text), app.can_join_topic(text) to authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('get_me','update_nickname','set_avatar','list_groups','get_group','create_group','join_group','update_group',
      'transfer_owner','leave_group','remove_member','get_feed','get_feed_dates','list_suggestions','suggest_topic','update_suggestion',
      'delete_suggestion','vote_topic','submit_drawing','list_messages','send_message','delete_message','list_notifications',
      'read_notifications','get_notification_settings','set_notifications','delete_account_data','next_file_deletions','finish_file_deletions','allow_signup')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f.sig);
    execute format('grant execute on function %s to %s', f.sig,
      case when f.proname in ('delete_account_data','next_file_deletions','finish_file_deletions','allow_signup') then 'service_role' else 'authenticated' end);
  end loop;
end $$;
