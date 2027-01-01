import { createClient } from 'npm:@supabase/supabase-js@2';

// Called hourly by pg_cron. Deployed with verify_jwt = false, so the shared secret is the only gate.
Deno.serve(async (request) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || request.headers.get('x-cron-secret') !== secret) return new Response('forbidden', { status: 403 });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const { data, error } = await admin.rpc('next_file_deletions');
  if (error) throw error;

  const byBucket = new Map<string, string[]>();
  for (const { bucket, path } of data as { bucket: string; path: string }[]) {
    byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), path]);
  }
  let deleted = 0;
  let failed = 0;
  for (const [bucket, paths] of byBucket) {
    const removed = await admin.storage.from(bucket).remove(paths);
    const done = removed.error ?? (await admin.rpc('finish_file_deletions', { p_bucket: bucket, p_paths: paths })).error;
    if (done) {
      // Rows stay queued, so the next run retries them.
      console.error('cleanup failed', bucket, done);
      failed += paths.length;
    } else {
      deleted += paths.length;
    }
  }
  return Response.json({ deleted, failed }, { status: failed ? 500 : 200 });
});
