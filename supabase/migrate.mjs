/**
 * Applies new migrations in one transaction. `--check` runs everything and rolls back.
 * Needs POSTGRES_URL_NON_POOLING in the environment and `npm ci` in supabase/tests.
 */
import { createRequire } from 'node:module';
import { readdir, readFile } from 'node:fs/promises';
const pg = createRequire(new URL('./tests/', import.meta.url))('pg');

const url = new URL(process.env.POSTGRES_URL_NON_POOLING);
url.search = '';
const db = new pg.Client({ connectionString: url.href, ssl: { rejectUnauthorized: false } });
await db.connect();
try {
  await db.query('begin');
  await db.query('select pg_advisory_xact_lock(20270101)');
  const ready = (await db.query("select to_regclass('app.migrations') t")).rows[0].t;
  const done = new Set(ready ? (await db.query('select name from app.migrations')).rows.map((r) => r.name) : []);
  const folder = new URL('./migrations/', import.meta.url);
  for (const name of (await readdir(folder)).filter((f) => f.endsWith('.sql') && !done.has(f)).sort()) {
    await db.query(await readFile(new URL(name, folder), 'utf8'));
    await db.query('create table if not exists app.migrations (name text primary key, applied_at timestamptz not null default now())');
    await db.query('alter table app.migrations enable row level security');
    await db.query('insert into app.migrations (name) values ($1)', [name]);
    console.log('ran', name);
  }
  const check = process.argv.includes('--check');
  await db.query(check ? 'rollback' : 'commit');
  console.log(check ? 'check passed, rolled back' : 'committed');
} catch (error) {
  await db.query('rollback');
  throw error;
} finally {
  await db.end();
}
