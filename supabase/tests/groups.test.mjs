import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb, fails } from './db.mjs';
const db = await createDb();
const roles = async (g) => Object.fromEntries((await db.admin('select user_id, role from app.members where group_id = $1', [g])).map((m) => [m.user_id, m.role]));

test('group size is limited to 2..12 and joining a full group fails', async () => {
  const u = await db.user('방장');
  for (const n of [1, 13]) await fails(db.rpc(u, 'create_group', { p_name: '그룹', p_max_members: n }), 'BAD_REQUEST');
  const g = await db.group(2, 2);
  await fails(db.rpc(u, 'join_group', { p_code: g.code }), 'GROUP_FULL');
  assert.match(g.code, /^[A-HJ-NP-Z2-9]{8}$/);
  const again = await db.rpc(g.users[1], 'join_group', { p_code: ` ${g.code.toLowerCase()} ` });
  assert.equal(again.members.length, 2);
});

test('owner must transfer before leaving; only the owner manages members', async () => {
  const { id, users: [a, b, c] } = await db.group(3);
  await fails(db.rpc(a, 'leave_group', { p_group: id }), 'OWNER_TRANSFER_REQUIRED');
  await fails(db.rpc(b, 'remove_member', { p_group: id, p_user: c }), 'FORBIDDEN');
  await fails(db.rpc(b, 'update_group', { p_group: id, p_name: '변경', p_max_members: 6 }), 'FORBIDDEN');
  await fails(db.rpc(a, 'update_group', { p_group: id, p_name: '변경', p_max_members: 2 }), 'BAD_REQUEST');
  await fails(db.rpc(a, 'remove_member', { p_group: id, p_user: a }), 'FORBIDDEN');
  await db.rpc(a, 'transfer_owner', { p_group: id, p_user: b });
  assert.deepEqual(await roles(id), { [a]: 'MEMBER', [b]: 'OWNER', [c]: 'MEMBER' });
  await db.rpc(a, 'leave_group', { p_group: id });
  await fails(db.rpc(a, 'get_group', { p_group: id }), 'NOT_GROUP_MEMBER');
  await fails(db.rpc(b, 'transfer_owner', { p_group: id, p_user: a }), 'NOT_GROUP_MEMBER');
  await db.rpc(b, 'remove_member', { p_group: id, p_user: c });
  assert.deepEqual(await roles(id), { [b]: 'OWNER' });
});

test('a group whose last member left gets a new owner on rejoin', async () => {
  const { id, code, users: [a] } = await db.group(1);
  await db.rpc(a, 'leave_group', { p_group: id });
  const b = await db.user('새방장');
  await db.rpc(b, 'join_group', { p_code: code });
  assert.deepEqual(await roles(id), { [b]: 'OWNER' });
});

test('account deletion hands over ownership, hides content and is repeatable', async () => {
  const { id, users: [a, b, c] } = await db.group(3);
  const avatar = await db.upload(a, null, 'avatars');
  await db.rpc(a, 'set_avatar', { p_path: avatar });
  assert.equal(await db.canRead(b, 'avatars', avatar), true);
  const d = await db.draw(a, id);
  const m = await db.rpc(a, 'send_message', { p_group: id, p_content: '안녕' });
  await db.rpc(b, 'send_message', { p_group: id, p_content: '답장', p_reply_to: m.id });
  await db.rpc(b, 'send_message', { p_group: id, p_content: '남는 말' });
  const solo = await db.rpc(a, 'create_group', { p_name: '혼자', p_max_members: 2 });
  for (let i = 0; i < 2; i += 1) await db.rpc(null, 'delete_account_data', { p_user: a }, 'service_role');
  assert.deepEqual(await roles(id), { [b]: 'OWNER', [c]: 'MEMBER' });
  assert.equal((await db.admin('select 1 from app.groups where id = $1', [solo.id])).length, 0);
  const { messages } = await db.rpc(b, 'list_messages', { p_group: id });
  assert.deepEqual(messages.map((x) => [x.content, x.replyTo]), [['답장', null], ['남는 말', null]]);
  const feed = await db.rpc(b, 'get_feed', { p_group: id, p_date: '2027-01-10' });
  assert.equal(feed.members.length, 2);
  const queued = (await db.admin('select path from app.file_deletions')).map((x) => x.path);
  assert.ok(queued.includes(d.imagePath) && queued.includes(avatar));
  const [p] = await db.admin('select * from app.profiles where id = $1', [a]);
  assert.deepEqual([p.status, p.nickname, p.avatar_path], ['DELETED', '탈퇴한 사용자', null]);
  await fails(db.rpc(a, 'get_me'), 'UNAUTHORIZED');
});

test('sole owner account deletion removes the group and queues every file', async () => {
  const { id, users: [a, b] } = await db.group(2);
  const d = await db.draw(b, id);
  await db.rpc(b, 'leave_group', { p_group: id });
  await db.rpc(null, 'delete_account_data', { p_user: a }, 'service_role');
  assert.equal((await db.admin('select 1 from app.groups where id = $1', [id])).length, 0);
  assert.equal((await db.admin('select 1 from app.file_deletions where path = $1', [d.imagePath])).length, 1);
});
