import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb, fails } from './db.mjs';
const db = await createDb();

test('clients cannot touch tables or internal functions', async () => {
  const u = await db.user('사용자');
  const tables = await db.admin(`select c.relname, c.relrowsecurity from pg_class c where c.relnamespace = 'app'::regnamespace and c.relkind = 'r'`);
  assert.ok(tables.length >= 10);
  for (const t of tables) {
    assert.equal(t.relrowsecurity, true, t.relname);
    await assert.rejects(db.as(u, `select * from app.${t.relname}`), /permission denied/);
  }
  await assert.rejects(db.as(u, 'select app.ensure_topic(1, current_date)'), /permission denied/);
  const open = await db.admin(`select proname from pg_proc where pronamespace = 'app'::regnamespace and has_function_privilege('authenticated', oid, 'execute')`);
  assert.deepEqual(open.map((x) => x.proname).sort(), ['can_join_topic', 'can_upload_object', 'can_view_object']);
});

test('no RPC is open to anonymous callers and service RPCs reject users', async () => {
  const fns = await db.admin(`select proname, prosecdef, proconfig, has_function_privilege('anon', oid, 'execute') anon,
    has_function_privilege('authenticated', oid, 'execute') auth from pg_proc where pronamespace = 'public'::regnamespace`);
  assert.equal(fns.length, 31);
  for (const f of fns) {
    assert.equal(f.anon, false, f.proname);
    assert.equal(f.prosecdef, true, f.proname);
    assert.deepEqual(f.proconfig, ['search_path=""'], f.proname);
  }
  assert.deepEqual(fns.filter((f) => !f.auth).map((f) => f.proname).sort(), ['allow_signup', 'delete_account_data', 'finish_file_deletions', 'next_file_deletions']);
  await fails(db.rpc(null, 'get_me'), 'UNAUTHORIZED');
});

test('chat: reply, delete own only, no cross-group references, paging', async () => {
  const { id, users: [a, b] } = await db.group(2); const other = await db.group(1);
  const m = await db.rpc(a, 'send_message', { p_group: id, p_content: '원본' });
  const r = await db.rpc(b, 'send_message', { p_group: id, p_content: '답장', p_reply_to: m.id });
  assert.equal(r.replyTo.content, '원본');
  await fails(db.rpc(b, 'delete_message', { p_id: m.id }), 'FORBIDDEN');
  await fails(db.rpc(other.users[0], 'delete_message', { p_id: m.id }), 'CHAT_MESSAGE_NOT_FOUND');
  await fails(db.rpc(other.users[0], 'send_message', { p_group: other.id, p_content: 'x', p_reply_to: m.id }), 'CHAT_MESSAGE_NOT_FOUND');
  const d = await db.draw(a, id);
  await fails(db.rpc(a, 'send_message', { p_group: id, p_content: 'x', p_reply_to: m.id, p_drawing: d.id }), 'BAD_REQUEST');
  await db.rpc(a, 'delete_message', { p_id: m.id });
  const page = await db.rpc(a, 'list_messages', { p_group: id, p_size: 1 });
  assert.deepEqual([page.messages[0].content, page.messages[0].replyTo, page.nextCursor], ['답장', null, r.id]);
  assert.deepEqual((await db.rpc(a, 'list_messages', { p_group: id, p_before: r.id })).messages, []);
});

test('realtime: only members can listen and the signal carries no content', async () => {
  const { id, users: [a] } = await db.group(1); const outsider = await db.user('외부인');
  await db.rpc(a, 'send_message', { p_group: id, p_content: '비밀' });
  const listen = (u) => db.as(u, `select m.* from (select set_config('realtime.topic', $1, true)) s, realtime.messages m where m.topic = $1`, [`group:${id}`]);
  const seen = await listen(a);
  assert.ok(seen.length > 0);
  assert.ok(!JSON.stringify(seen).includes('비밀'));
  assert.equal((await listen(outsider)).length, 0);
});

test('avatars are visible to group mates only', async () => {
  const { users: [a, b] } = await db.group(2); const outsider = await db.user('외부인');
  const path = await db.upload(a, null, 'avatars');
  await fails(db.rpc(b, 'set_avatar', { p_path: path }), 'BAD_REQUEST');
  await db.rpc(a, 'set_avatar', { p_path: path });
  assert.deepEqual([await db.canRead(b, 'avatars', path), await db.canRead(outsider, 'avatars', path)], [true, false]);
});

test('accounts of the other app in this project are ignored', async () => {
  const player = await db.user('게임유저', 'meltdown');
  assert.equal((await db.admin('select 1 from app.profiles where id = $1', [player])).length, 0);
  await fails(db.rpc(player, 'list_groups'), 'UNAUTHORIZED');
  await assert.rejects(db.upload(player, null, 'avatars'), /row-level security/);
  assert.equal(await db.rpc(null, 'delete_account_data', { p_user: player }, 'service_role'), false);
});

test('sign-ups are limited per address', async () => {
  const tries = [];
  for (let i = 0; i < 11; i += 1) tries.push(await db.rpc(null, 'allow_signup', { p_key: 'k' }, 'service_role'));
  assert.deepEqual([tries[9], tries[10]], [true, false]);
  assert.equal(await db.rpc(null, 'allow_signup', { p_key: 'other' }, 'service_role'), true);
});
