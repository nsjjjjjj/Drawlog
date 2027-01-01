import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb, fails } from './db.mjs';
const db = await createDb();
const feed = (u, g, d = '2027-01-10') => db.rpc(u, 'get_feed', { p_group: g, p_date: d });

test('locked drawings cannot be reached through feed, lobby, quotes, files or playback', async () => {
  const { id, users: [a, b] } = await db.group(2); const outsider = await db.user('외부인');
  const stroke = await db.upload(a, id, 'strokes');
  const d = await db.draw(a, id, { p_stroke_path: stroke, p_share_process: true });
  await db.rpc(a, 'send_message', { p_group: id, p_content: '봐줘', p_drawing: d.id });
  const locked = await feed(b, id);
  assert.equal(locked.feedLocked, true);
  assert.deepEqual(locked.members.map((m) => [m.submitted, m.drawing]), [[true, null], [false, null]]);
  const quote = (await db.rpc(b, 'list_messages', { p_group: id })).messages[0].quote;
  assert.deepEqual([quote.locked, quote.imagePath], [true, null]);
  assert.deepEqual((await db.rpc(b, 'get_group', { p_group: id })).today.previews, []);
  await fails(db.rpc(b, 'send_message', { p_group: id, p_content: '인용', p_drawing: d.id }), 'DRAWING_NOT_FOUND');
  for (const who of [b, outsider]) {
    assert.equal(await db.canRead(who, 'drawings', d.imagePath), false);
    assert.equal(await db.canRead(who, 'strokes', stroke), false);
  }
  await fails(feed(outsider, id), 'NOT_GROUP_MEMBER');
  await fails(db.rpc(outsider, 'list_messages', { p_group: id }), 'NOT_GROUP_MEMBER');
  const everything = JSON.stringify([locked, await db.rpc(b, 'list_groups'), await db.rpc(b, 'list_messages', { p_group: id })]);
  assert.ok(!everything.includes(d.imagePath) && !everything.includes(stroke));

  await db.draw(b, id);
  assert.equal((await feed(b, id)).members[0].drawing.strokePath, stroke);
  assert.equal(await db.canRead(b, 'drawings', d.imagePath), true);
  assert.equal(await db.canRead(b, 'strokes', stroke), true);
  assert.equal(await db.canRead(outsider, 'drawings', d.imagePath), false);
});

test('playback stays private unless the author shares it', async () => {
  const { id, users: [a, b] } = await db.group(2);
  const stroke = await db.upload(a, id, 'strokes');
  await db.draw(a, id, { p_stroke_path: stroke }); await db.draw(b, id);
  assert.equal((await feed(b, id)).members[0].drawing.strokePath, null);
  assert.equal(await db.canRead(b, 'strokes', stroke), false);
  assert.equal(await db.canRead(a, 'strokes', stroke), true);
});

test('one drawing a day, edits need the current revision, old files are queued', async () => {
  const { id, users: [a] } = await db.group(1);
  const d = await db.draw(a, id);
  await fails(db.draw(a, id), 'DRAWING_ALREADY_SUBMITTED');
  const next = await db.draw(a, id, { p_revision: 1 });
  assert.deepEqual([next.id, next.revision], [d.id, 2]);
  await fails(db.draw(a, id, { p_revision: 1 }), 'DRAWING_CONFLICT');
  assert.equal((await db.admin('select 1 from app.file_deletions where path = $1', [d.imagePath])).length, 1);
  assert.equal(await db.canRead(a, 'drawings', d.imagePath), false);
});

test('files must be uploaded by the submitter into their own folder', async () => {
  const { id, users: [a, b] } = await db.group(2); const other = await db.group(1);
  const topic = (await feed(a, id)).dailyTopic.id;
  const submit = (who, path) => db.rpc(who, 'submit_drawing', { p_group: id, p_topic: topic, p_image_path: path });
  const mine = await db.upload(a, id);
  await fails(submit(b, mine), 'BAD_REQUEST');
  await fails(submit(a, mine.replace(/[^/]+\.webp/, '00000000-0000-0000-0000-000000000000.webp')), 'BAD_REQUEST');
  await assert.rejects(db.upload(a, other.id), /row-level security/);
  await assert.rejects(db.as(b, 'insert into storage.objects (bucket_id, name) values ($1, $2)', ['drawings', `${id}/${a}/x.webp`]), /row-level security/);
});

test('after midnight yesterday opens, saving to it fails and today is reachable', async () => {
  const { id, users: [a, b] } = await db.group(2);
  const d = await db.draw(a, id); const topic = (await feed(b, id)).dailyTopic.id; const path = await db.upload(b, id);
  await db.setToday('2027-01-11');
  await fails(db.rpc(b, 'submit_drawing', { p_group: id, p_topic: topic, p_image_path: path }), 'DRAWING_LOCKED');
  await fails(db.rpc(a, 'submit_drawing', { p_group: id, p_topic: topic, p_image_path: await db.upload(a, id), p_revision: 1 }), 'DRAWING_LOCKED');
  assert.equal((await feed(b, id)).members[0].drawing.id, d.id);
  assert.equal(await db.canRead(b, 'drawings', d.imagePath), true);
  const today = await feed(b, id, '2027-01-11');
  assert.equal(today.dailyTopic.date, '2027-01-11');
  assert.deepEqual(await db.rpc(b, 'get_feed_dates', { p_group: id }), ['2027-01-10']);
  await db.setToday('2027-01-10');
});

test('empty and future dates never create topics', async () => {
  const { id, users: [a] } = await db.group(1);
  assert.equal((await feed(a, id, '2027-01-05')).dailyTopic, null);
  await fails(feed(a, id, '2027-01-11'), 'BAD_REQUEST');
  assert.equal((await db.admin('select 1 from app.daily_topics where group_id = $1', [id])).length, 1);
});

test('cleanup only collects unattached uploads older than a day', async () => {
  const { id, users: [a] } = await db.group(1);
  const used = (await db.draw(a, id)).imagePath; const stale = await db.upload(a, id); const fresh = await db.upload(a, id);
  await db.admin("update storage.objects set created_at = now() - interval '2 days' where name in ($1, $2)", [used, stale]);
  const paths = (await db.as(null, 'select * from public.next_file_deletions()', [], 'service_role')).map((x) => x.path);
  assert.deepEqual([used, stale, fresh].map((p) => paths.includes(p)), [false, true, false]);
  await db.rpc(null, 'finish_file_deletions', { p_bucket: 'drawings', p_paths: [stale] }, 'service_role');
  assert.equal((await db.admin('select 1 from app.file_deletions where path = $1', [stale])).length, 0);
});

test('the author can hide a shared process later, others cannot change it', async () => {
  const { id, users: [a, b] } = await db.group(2);
  const stroke = await db.upload(a, id, 'strokes');
  const d = await db.draw(a, id, { p_stroke_path: stroke, p_share_process: true }); await db.draw(b, id);
  await db.setToday('2027-01-11');
  assert.equal(await db.canRead(b, 'strokes', stroke), true);
  await fails(db.rpc(b, 'set_share_process', { p_drawing: d.id, p_share: false }), 'DRAWING_NOT_FOUND');
  await db.rpc(a, 'set_share_process', { p_drawing: d.id, p_share: false });
  assert.equal(await db.canRead(b, 'strokes', stroke), false);
  assert.equal(await db.canRead(a, 'strokes', stroke), true);
  await db.setToday('2027-01-10');
});

test('cleanup never hands out a file in use and old uploads cannot be attached', async () => {
  const { id, users: [a] } = await db.group(1);
  const old = await db.upload(a, id);
  await db.admin("update storage.objects set created_at = now() - interval '13 hours' where name = $1", [old]);
  const topic = (await feed(a, id)).dailyTopic.id;
  await fails(db.rpc(a, 'submit_drawing', { p_group: id, p_topic: topic, p_image_path: old }), 'BAD_REQUEST');
  const used = (await db.draw(a, id)).imagePath;
  await db.admin("insert into app.file_deletions (bucket, path) values ('drawings', $1)", [used]);
  const paths = (await db.as(null, 'select * from public.next_file_deletions()', [], 'service_role')).map((x) => x.path);
  assert.equal(paths.includes(used), false);
});
