import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST') return reply(405, { message: '지원하지 않는 요청입니다.' });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer /i, '');
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return reply(401, { message: '인증이 필요합니다.' });

  // Data first: if removing the login fails, the account is already inactive and the user can retry.
  const wiped = await admin.rpc('delete_account_data', { p_user: data.user.id });
  if (wiped.error) {
    console.error('delete_account_data failed', wiped.error);
    return reply(500, { message: '탈퇴를 처리하지 못했습니다. 다시 시도해 주세요.' });
  }
  const removed = await admin.auth.admin.deleteUser(data.user.id);
  if (removed.error) {
    console.error('deleteUser failed', removed.error);
    return reply(500, { message: '탈퇴를 마치지 못했습니다. 다시 시도해 주세요.' });
  }
  return reply(200, { ok: true });
});
