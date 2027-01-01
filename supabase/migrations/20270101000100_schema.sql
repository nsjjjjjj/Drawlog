-- Tables live in a schema PostgREST does not expose. Clients only reach them through public RPCs.
create schema if not exists app;
revoke all on schema app from public;

create table app.profiles (
  id uuid primary key,
  nickname text not null check (char_length(nickname) between 2 and 40),
  avatar_path text unique,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'DELETED')),
  notifications_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table app.groups (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 2 and 80),
  invite_code text not null unique,
  max_members int not null check (max_members between 2 and 12),
  created_at timestamptz not null default now()
);

create table app.members (
  group_id bigint not null references app.groups on delete cascade,
  user_id uuid not null references app.profiles,
  role text not null check (role in ('OWNER', 'MEMBER')),
  notifications_enabled boolean not null default true,
  joined_at timestamptz not null default clock_timestamp(),
  primary key (group_id, user_id)
);
create unique index members_one_owner on app.members (group_id) where role = 'OWNER';
create index members_user on app.members (user_id);

create table app.suggestions (
  id bigint generated always as identity primary key,
  group_id bigint not null references app.groups on delete cascade,
  user_id uuid not null references app.profiles,
  target_date date not null,
  text text not null check (char_length(text) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (group_id, user_id, target_date)
);

create table app.votes (
  group_id bigint not null references app.groups on delete cascade,
  user_id uuid not null references app.profiles,
  target_date date not null,
  suggestion_id bigint not null references app.suggestions on delete cascade,
  primary key (group_id, user_id, target_date)
);
create index votes_suggestion on app.votes (suggestion_id);

create table app.daily_topics (
  id bigint generated always as identity primary key,
  group_id bigint not null references app.groups on delete cascade,
  topic_date date not null,
  text text not null check (char_length(text) between 1 and 120),
  suggestion_id bigint references app.suggestions on delete set null,
  unique (group_id, topic_date)
);

create table app.drawings (
  id bigint generated always as identity primary key,
  group_id bigint not null references app.groups on delete cascade,
  topic_id bigint not null references app.daily_topics on delete cascade,
  user_id uuid not null references app.profiles,
  image_path text not null unique,
  stroke_path text unique,
  share_process boolean not null default false,
  revision int not null default 1,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (topic_id, user_id)
);
create index drawings_group on app.drawings (group_id);
create index drawings_user on app.drawings (user_id);

create table app.messages (
  id bigint generated always as identity primary key,
  group_id bigint not null references app.groups on delete cascade,
  user_id uuid not null references app.profiles,
  content text not null check (char_length(content) between 1 and 1000),
  drawing_id bigint references app.drawings on delete set null,
  reply_to_id bigint references app.messages on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index messages_page on app.messages (group_id, id desc) where deleted_at is null;
create index messages_user on app.messages (user_id);
create index messages_drawing on app.messages (drawing_id);
create index messages_reply on app.messages (reply_to_id);

create table app.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references app.profiles,
  group_id bigint references app.groups on delete cascade,
  type text not null,
  title text not null,
  message text not null,
  target_type text not null,
  target_id bigint,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user on app.notifications (user_id, id desc);

-- Storage files must be removed through the Storage API, so SQL only queues them.
create table app.file_deletions (
  bucket text not null,
  path text not null,
  queued_at timestamptz not null default now(),
  primary key (bucket, path)
);

-- Sign-up attempts per hashed address.
create table app.signup_attempts (
  key text primary key,
  window_start timestamptz not null default now(),
  hits int not null default 1
);

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t.tablename);
    execute format('revoke all on app.%I from public, anon, authenticated', t.tablename);
  end loop;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('drawings', 'drawings', false, 5242880, array['image/webp', 'image/png']),
  ('strokes', 'strokes', false, 786432, array['application/gzip']),
  ('avatars', 'avatars', false, 2097152, array['image/webp', 'image/png', 'image/jpeg']);
