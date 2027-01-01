import { adminClient, reply } from './_server.js';

export async function POST(request) {
  const admin = adminClient();
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer /i, '');
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return reply(401, { message: '인증이 필요합니다.' });
  // The other app in this project has its own accounts, which must never be removed from here.
  if (data.user.app_metadata?.app !== 'drawlog') return reply(403, { message: 'Drawlog 계정이 아닙니다.' });

  // Data first: if removing the login fails, the account is already inactive and the user can retry.
  const wiped = await admin.rpc('delete_account_data', { p_user: data.user.id });
  if (wiped.error) throw wiped.error;
  if (!wiped.data) return reply(403, { message: 'Drawlog 계정이 아닙니다.' });
  const removed = await admin.auth.admin.deleteUser(data.user.id);
  if (removed.error) throw removed.error;
  return reply(200, { ok: true });
}
