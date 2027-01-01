import { createHmac } from 'node:crypto';
import { adminClient, reply } from './_server.js';

// The Supabase project is shared and keeps email confirmation on, so accounts are created here.
export async function POST(request) {
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const nickname = typeof body?.nickname === 'string' ? body.nickname.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return reply(400, { message: '이메일을 확인해 주세요.' });
  if (nickname.length < 2 || nickname.length > 40) return reply(400, { message: '닉네임은 2~40자로 입력해 주세요.' });
  if (password.length < 6 || password.length > 72) return reply(400, { message: '비밀번호는 6~72자로 입력해 주세요.' });

  const admin = adminClient();
  const address = (request.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  const key = createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY).update(address).digest('hex');
  const allowed = await admin.rpc('allow_signup', { p_key: key });
  if (allowed.error) throw allowed.error;
  if (!allowed.data) return reply(429, { message: '가입 요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' });

  const { error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { nickname }, app_metadata: { app: 'drawlog' },
  });
  if (error?.code === 'email_exists') return reply(409, { message: '이미 가입한 이메일입니다.' });
  if (error?.code === 'weak_password') return reply(400, { message: '더 어려운 비밀번호를 써 주세요.' });
  if (error) throw error;
  return reply(201, { ok: true });
}
