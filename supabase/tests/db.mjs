import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

// Minimal stand-ins for the parts of Supabase the migrations touch.
const SUPABASE_STUB = `
create role anon; create role authenticated; create role service_role bypassrls;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create schema auth; create schema storage; create schema realtime;
grant usage on schema public, auth, storage, realtime to anon, authenticated, service_role;
create table auth.users (id uuid primary key, raw_user_meta_data jsonb, raw_app_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text, name text, created_at timestamptz default now(), primary key (bucket_id, name));
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon, authenticated;
create table realtime.messages (topic text, event text, payload jsonb, private boolean);
alter table realtime.messages enable row level security;
grant select, insert on realtime.messages to authenticated;
create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic', true) $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean) returns void language sql
  as $$ insert into realtime.messages values (topic, event, payload, private) $$;
`;
const MIGRATIONS = ['20270101000100_schema', '20270101000200_rules', '20270101000300_api', '20270101000500_signup_trigger', '20270101000600_review_fixes'];

const SNAPSHOT = new URL('./.snapshot.tar', import.meta.url);

// Migrating a fresh database is the slow part, so prepare.mjs does it once and every test file loads the result.
export async function prepare() {
  const pg = await PGlite.create();
  await pg.exec(SUPABASE_STUB);
  for (const name of MIGRATIONS) await pg.exec(await readFile(new URL(`../migrations/${name}.sql`, import.meta.url), 'utf8'));
  await writeFile(SNAPSHOT, Buffer.from(await (await pg.dumpDataDir('none')).arrayBuffer()));
  await pg.close();
}

export async function createDb() {
  const pg = await PGlite.create({ loadDataDir: new Blob([await readFile(SNAPSHOT)]) });
  const admin = async (sql, params) => (await pg.query(sql, params)).rows;

  // Runs as the real client role, so grants and RLS apply.
  async function as(user, sql, params, role = 'authenticated') {
    return pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.uid', $1, true)`, [user ?? '']);
      await tx.exec(`set local role ${role}`);
      return (await tx.query(sql, params)).rows;
    });
  }
  async function rpc(user, name, args = {}, role) {
    const keys = Object.keys(args);
    const rows = await as(user, `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, Object.values(args), role);
    return rows[0].r;
  }
  async function user(nickname, app = 'drawlog') {
    const id = randomUUID();
    // Same two steps as Supabase Auth.
    await admin('insert into auth.users values ($1, $2)', [id, JSON.stringify({ nickname })]);
    await admin('update auth.users set raw_app_meta_data = $2 where id = $1', [id, JSON.stringify({ app })]);
    return id;
  }
  async function upload(owner, group, bucket = 'drawings') {
    const ext = { drawings: 'webp', strokes: 'json.gz', avatars: 'webp' }[bucket];
    const path = `${bucket === 'avatars' ? '' : `${group}/`}${owner}/${randomUUID()}.${ext}`;
    await as(owner, 'insert into storage.objects (bucket_id, name) values ($1, $2)', [bucket, path]);
    return path;
  }
  const setToday = (date) => pg.exec(`create or replace function app.today() returns date language sql stable as $$ select date '${date}' $$`);
  const canRead = async (who, bucket, path) =>
    (await as(who, 'select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, path])).length === 1;

  async function group(size = 3, max = 6) {
    const users = [];
    for (let i = 0; i < size; i += 1) users.push(await user(`친구${i}`));
    const g = await rpc(users[0], 'create_group', { p_name: '그림 친구들', p_max_members: max });
    for (const u of users.slice(1)) await rpc(u, 'join_group', { p_code: g.inviteCode });
    return { id: g.id, code: g.inviteCode, users };
  }
  async function draw(who, g, extra = {}) {
    const feed = await rpc(who, 'get_feed', { p_group: g, p_date: (await rpc(who, 'get_me')).today });
    return rpc(who, 'submit_drawing', { p_group: g, p_topic: feed.dailyTopic.id, p_image_path: await upload(who, g), ...extra });
  }
  await setToday('2027-01-10');
  return { pg, admin, as, rpc, user, upload, setToday, canRead, group, draw };
}

export const fails = (promise, code) => assert.rejects(promise, (e) => {
  assert.equal(e.detail ?? e.code, code, e.message);
  return true;
});
