import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb, fails } from './db.mjs';
const db = await createDb();
const suggest = (u, g, text, date = '2027-01-11') => db.rpc(u, 'suggest_topic', { p_group: g, p_target: date, p_text: text });
const topicOn = async (g, date) => (await db.admin('select * from app.ensure_topic($1, $2)', [g, date]))[0];

test('one suggestion per person, locked once voted, only for tomorrow', async () => {
  const { id, users: [a, b] } = await db.group(2);
  const s = await suggest(a, id, ' 고양이 ');
  await fails(suggest(a, id, '또'), 'TOPIC_ALREADY_EXISTS');
  await fails(suggest(b, id, '오늘', '2027-01-10'), 'BAD_REQUEST');
  await fails(db.rpc(b, 'update_suggestion', { p_id: s, p_text: '남의것' }), 'NOT_FOUND');
  await db.rpc(a, 'update_suggestion', { p_id: s, p_text: '강아지' });
  await db.rpc(b, 'vote_topic', { p_id: s });
  await fails(db.rpc(a, 'update_suggestion', { p_id: s, p_text: '변경' }), 'TOPIC_LOCKED_BY_VOTE');
  await fails(db.rpc(a, 'delete_suggestion', { p_id: s }), 'TOPIC_LOCKED_BY_VOTE');
  const list = await db.rpc(a, 'list_suggestions', { p_group: id });
  assert.deepEqual(list.suggestions.map((x) => [x.text, x.voteCount, x.mine, x.editable]), [['강아지', 1, true, false]]);
});

test('revoting replaces the earlier vote', async () => {
  const { id, users: [a, b] } = await db.group(2);
  const s1 = await suggest(a, id, '하나'); const s2 = await suggest(b, id, '둘');
  await db.rpc(a, 'vote_topic', { p_id: s1 }); await db.rpc(a, 'vote_topic', { p_id: s2 });
  const list = await db.rpc(a, 'list_suggestions', { p_group: id });
  assert.equal(list.myVote, s2);
  assert.deepEqual(list.suggestions.map((x) => x.voteCount), [0, 1]);
});

test('most votes win, ties pick among leaders, no suggestions use a default', async () => {
  const { id, users: [a, b, c] } = await db.group(3);
  const ids = [await suggest(a, id, '가'), await suggest(b, id, '나'), await suggest(c, id, '다')];
  await db.rpc(a, 'vote_topic', { p_id: ids[0] }); await db.rpc(b, 'vote_topic', { p_id: ids[1] });
  const seen = new Set();
  for (let i = 0; i < 40; i += 1) {
    seen.add((await topicOn(id, '2027-01-11')).text);
    await db.admin('delete from app.daily_topics where group_id = $1 and topic_date = $2', [id, '2027-01-11']);
  }
  assert.deepEqual([...seen].sort(), ['가', '나']);
  await db.rpc(b, 'vote_topic', { p_id: ids[0] });
  const t = await topicOn(id, '2027-01-11');
  assert.equal(t.text, '가');
  assert.equal((await topicOn(id, '2027-01-11')).id, t.id);
  assert.ok((await topicOn(id, '2027-01-12')).text.length > 1);
});

test('reminders skip people who finished, opted out or were deleted', async () => {
  const { id, users: [a, b, c, d] } = await db.group(4);
  await db.draw(a, id);
  await db.rpc(b, 'set_notifications', { p_enabled: false });
  await db.rpc(c, 'set_notifications', { p_enabled: false, p_group: id });
  await db.pg.exec('delete from app.notifications; select app.run_noon()');
  const got = (await db.admin('select user_id from app.notifications where group_id = $1', [id])).map((x) => x.user_id);
  assert.deepEqual(got, [d]);
  await db.pg.exec('delete from app.notifications; select app.run_night()');
  assert.equal((await db.admin('select 1 from app.notifications where group_id = $1', [id])).length, 0);
  const s = await suggest(a, id, '밤'); await db.rpc(a, 'vote_topic', { p_id: s });
  await db.pg.exec('select app.run_night(); select app.run_midnight()');
  assert.deepEqual((await db.admin('select user_id from app.notifications where group_id = $1', [id])).map((x) => x.user_id), [d]);
  assert.equal((await db.rpc(d, 'get_me')).unreadCount, 1);
  await db.rpc(d, 'read_notifications');
  assert.equal((await db.rpc(d, 'get_me')).unreadCount, 0);
});
