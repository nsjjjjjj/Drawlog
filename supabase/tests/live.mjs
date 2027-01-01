// End-to-end check against the real project with two throwaway accounts, which it deletes again.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
const { createClient } = createRequire(new URL('../../frontend/', import.meta.url))('@supabase/supabase-js');
const { POST: signup } = await import('../../frontend/api/signup.js');
const { POST: deleteAccount } = await import('../../frontend/api/delete-account.js');
const { GET: cleanup } = await import('../../frontend/api/cleanup.js');
const { SUPABASE_URL: url, SUPABASE_ANON_KEY: key } = process.env;
process.env.CRON_SECRET ??= randomUUID();

const run = randomUUID().slice(0, 8);
const post = (body, token) => new Request('http://x/', { method: 'POST', body: JSON.stringify(body ?? {}),
  headers: { 'x-forwarded-for': `test-${run}`, ...(token && { authorization: `Bearer ${token}` }) } });
const must = ({ data, error }) => { if (error) throw error; return data; };
const ok = (name) => console.log('ok', name);
const people = [];

async function join(nickname) {
  const login = { email: `drawlog-${run}-${people.length}@example.com`, password: randomUUID() };
  assert.equal((await signup(post({ ...login, nickname }))).status, 201);
  const c = createClient(url, key, { auth: { persistSession: false } });
  const { session } = must(await c.auth.signInWithPassword(login));
  const me = { c, login, token: session.access_token, id: session.user.id, rpc: async (n, a) => must(await c.rpc(n, a)) };
  people.push(me);
  return me;
}
const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const upload = async (who, g, bucket = 'drawings') => {
  const stroke = bucket === 'strokes';
  const path = `${g}/${who.id}/${randomUUID()}.${stroke ? 'json.gz' : 'webp'}`;
  must(await who.c.storage.from(bucket).upload(path, webp, { contentType: stroke ? 'application/gzip' : 'image/webp' }));
  return path;
};
const signed = async (who, bucket, path) => (await who.c.storage.from(bucket).createSignedUrl(path, 60)).data?.signedUrl;

let paths = [];
try {
  const a = await join('테스트가'); const b = await join('테스트나');
  assert.equal((await signup(post({ ...a.login, nickname: '중복' }))).status, 409);
  ok('signup and login');
  const g = await a.rpc('create_group', { p_name: `테스트 ${run}`, p_max_members: 2 });
  await b.rpc('join_group', { p_code: g.inviteCode });
  const { today } = await a.rpc('get_me');
  const feed = (who) => who.rpc('get_feed', { p_group: g.id, p_date: today });
  ok('create and join group');

  await b.c.realtime.setAuth(b.token);
  let signal; const heard = new Promise((r) => { signal = r; });
  // An idle project creates its message partitions on the first connection, so early joins can fail.
  const listen = () => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('realtime join timed out')), 10000);
    b.c.channel(`group:${g.id}`, { config: { private: true } }).on('broadcast', { event: 'changed' }, (m) => signal(m.payload))
      .subscribe((s, e) => { if (s === 'SUBSCRIBED') { clearTimeout(t); resolve(); } else if (s === 'CHANNEL_ERROR') { clearTimeout(t); reject(e ?? new Error(s)); } });
  });
  for (let i = 1; ; i += 1) {
    try { await listen(); break; } catch (e) {
      console.log('realtime join', i, e.message);
      if (i === 4) throw e;
      await b.c.removeAllChannels();
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  const topic = (await feed(a)).dailyTopic.id;
  const image = await upload(a, g.id); const stroke = await upload(a, g.id, 'strokes'); paths = [image];
  await a.rpc('submit_drawing', { p_group: g.id, p_topic: topic, p_image_path: image, p_stroke_path: stroke, p_share_process: true });
  // A project waking from idle can drop the first signals, so nudge it a few times.
  let payload;
  for (let i = 1; !payload; i += 1) {
    payload = await Promise.race([heard, new Promise((r) => setTimeout(r, 4000))]);
    if (!payload) {
      console.log('no realtime signal yet', i);
      assert.ok(i < 6, 'realtime never delivered');
      await a.rpc('send_message', { p_group: g.id, p_content: '신호 확인' });
    }
  }
  assert.deepEqual(Object.keys(payload).filter((k) => k !== 'id'), ['kind']);
  ok('submit and realtime signal');

  assert.equal((await feed(b)).members[0].drawing, null);
  assert.equal(await signed(b, 'drawings', image), undefined);
  assert.equal(await signed(b, 'strokes', stroke), undefined);
  assert.ok((await b.c.storage.from('drawings').upload(`${g.id}/${a.id}/${randomUUID()}.webp`, webp, { contentType: 'image/webp' })).error);
  ok('locked before submitting');
  const mine = await upload(b, g.id); paths.push(mine);
  await b.rpc('submit_drawing', { p_group: g.id, p_topic: topic, p_image_path: mine });
  const link = await signed(b, 'drawings', image);
  assert.equal(Buffer.compare(Buffer.from(await (await fetch(link)).arrayBuffer()), webp), 0);
  assert.ok(await signed(b, 'strokes', stroke));
  ok('unlocked after submitting');
  const anon = createClient(url, key, { auth: { persistSession: false } });
  assert.ok((await anon.rpc('list_groups')).error);
  assert.ok((await b.c.schema('app').from('drawings').select()).error);
  assert.ok((await b.c.rpc('next_file_deletions')).error);
  ok('tables, service RPCs and anonymous access are closed');
} finally {
  for (const p of people) {
    await p.c.removeAllChannels();
    assert.equal((await deleteAccount(post({}, p.token))).status, 200);
  }
}
assert.ok((await people[0].c.auth.signInWithPassword(people[0].login)).error);
assert.equal((await cleanup(new Request('http://x/'))).status, 403);
const done = await cleanup(new Request('http://x/', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
console.log('cleanup', done.status, await done.json());
assert.equal(done.status, 200);
ok('account deletion and file cleanup');
process.exit(0);
