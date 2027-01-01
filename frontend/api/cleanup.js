import { adminClient, reply } from './_server.js';

// Vercel Cron calls this daily with CRON_SECRET as the bearer token.
export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return reply(403, { message: 'forbidden' });
  const admin = adminClient();
  const { data, error } = await admin.rpc('next_file_deletions');
  if (error) throw error;

  const result = { deleted: 0, failed: 0 };
  for (const bucket of new Set(data.map((row) => row.bucket))) {
    const paths = data.filter((row) => row.bucket === bucket).map((row) => row.path);
    const problem = (await admin.storage.from(bucket).remove(paths)).error
      ?? (await admin.rpc('finish_file_deletions', { p_bucket: bucket, p_paths: paths })).error;
    // Failed rows stay queued for the next run.
    if (problem) console.error('cleanup failed', bucket, problem);
    result[problem ? 'failed' : 'deleted'] += paths.length;
  }
  return reply(result.failed ? 500 : 200, result);
}
