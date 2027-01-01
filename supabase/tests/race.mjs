// Real-server race check: account deletion against a concurrent join. PGlite has one connection, so it cannot test this.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
const url = new URL(process.env.POSTGRES_URL_NON_POOLING); url.search = '';
const open = async () => { const c = new pg.Client({ connectionString: url.href, ssl: { rejectUnauthorized: false } }); await c.connect(); return c; };
const [x, y] = await Promise.all([open(), open()]);
const [owner, guest] = [randomUUID(), randomUUID()]; let group;
const as = (c, id) => c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: id, role: 'authenticated' })]);
try {
  await x.query("insert into app.profiles (id, nickname) values ($1, '경합방장'), ($2, '경합손님')", [owner, guest]);
  await x.query('begin'); await as(x, owner);
  const g = (await x.query("select public.create_group('경합 검사', 4) r")).rows[0].r; group = g.id; await x.query('commit');
  await x.query('begin'); await as(x, guest); await x.query('select public.join_group($1)', [g.inviteCode]);
  let done = false; const wipe = y.query('select public.delete_account_data($1)', [guest]).then(() => { done = true; });
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(done, false, 'deletion must wait for the open join');
  await x.query('commit'); await wipe;
  assert.equal((await x.query('select 1 from app.members where user_id = $1', [guest])).rowCount, 0);
  await x.query('begin'); await as(x, guest);
  await assert.rejects(x.query('select public.join_group($1)', [g.inviteCode]), /인증이 필요합니다/); await x.query('rollback');
  console.log('ok account deletion and join cannot interleave');
} finally {
  if (group) await x.query('delete from app.groups where id = $1', [group]);
  await x.query('delete from app.profiles where id = any($1)', [[owner, guest]]);
  await Promise.all([x.end(), y.end()]);
}
