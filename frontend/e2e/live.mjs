// The real screens against the real Supabase project, with two throwaway accounts that are removed again.
// Needs SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVICE_ROLE_KEY. Serves api/ itself,
// or set BASE (and VERCEL_BYPASS for a protected preview) to check a deployment.
import { randomUUID } from 'node:crypto';
import { createServer as createHttp } from 'node:http';
import { mkdirSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import { POST as signup } from '../api/signup.js';
import { POST as deleteAccount } from '../api/delete-account.js';
import { GET as cleanup } from '../api/cleanup.js';
import { adminClient } from '../api/_server.js';

process.env.VITE_SUPABASE_URL = process.env.SUPABASE_URL;
process.env.VITE_SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const run = randomUUID().slice(0, 8);
const api = createHttp(async (req, res) => {
  const body = []; for await (const part of req) body.push(part);
  const handler = { '/api/signup': signup, '/api/delete-account': deleteAccount }[req.url];
  const answer = await handler(new Request('http://x/', { method: 'POST', body: Buffer.concat(body),
    headers: { 'x-forwarded-for': `ui-${run}`, ...(req.headers.authorization && { authorization: req.headers.authorization }) } }))
    .catch((error) => { console.error(error); return Response.json({ message: 'error' }, { status: 500 }); });
  res.writeHead(answer.status, { 'content-type': 'application/json' }).end(await answer.text());
}).listen(5199, '127.0.0.1');
const vite = await createServer({ server: { port: 5198, strictPort: true, host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:5199' } } });
await vite.listen();
const base = process.env.BASE ?? 'http://127.0.0.1:5198';
const shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();
const problems = [];
const emails = [];
const t0 = Date.now(); const ok = (name) => console.log('ok', `${((Date.now() - t0) / 1000).toFixed(1)}s`, name);

async function join(nickname, path = '/') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await context.addInitScript(() => localStorage.setItem('drawlog-install-guide-dismissed', 'true'));
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => problems.push(`${nickname}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${nickname}: ${m.text()}`); });
  const email = `drawlog-ui-${run}-${emails.length}@example.com`; emails.push(email);
  if (process.env.VERCEL_BYPASS) await page.goto(`${base}/?x-vercel-protection-bypass=${process.env.VERCEL_BYPASS}&x-vercel-set-bypass-cookie=true`);
  await page.goto(base + path);
  await page.getByRole('tab', { name: '회원가입' }).click();
  await page.getByLabel('닉네임').fill(nickname);
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel('비밀번호').fill(randomUUID());
  await page.getByRole('button', { name: '가입하고 시작하기' }).click();
  return page;
}
const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
async function stroke(page, y, color) {
  await page.getByRole('button', { name: color }).click();
  const box = await page.locator('canvas[aria-label="그리기 캔버스"]').boundingBox();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * (y + 0.1), { steps: 8 });
  await page.mouse.up();
}
async function save(page, share) {
  await page.getByRole('button', { name: '저장', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '그림 저장하기' });
  if (share) await dialog.getByRole('switch').click();
  await dialog.getByRole('button', { name: '저장하기' }).click();
  await expect(page.getByRole('button', { name: '내 그림 수정하기' })).toBeVisible({ timeout: 20000 });
}

let failed;
try {
  const a = await join('가람');
  await a.getByRole('button', { name: '새 그룹 만들기' }).click();
  const create = a.getByRole('dialog');
  await create.getByLabel('그룹 이름').pressSequentially(`시험 ${run}`);
  await create.getByLabel('첫 주제 (선택)').pressSequentially('창밖 풍경');
  await create.getByRole('button', { name: '그룹 만들기' }).click();
  await expect(a.getByRole('heading', { name: '창밖 풍경' })).toBeVisible({ timeout: 15000 });
  ok('sign up, create a group with a first topic');

  const admin = adminClient();
  await a.getByRole('button', { name: /메뉴 열기/ }).click();
  await a.getByRole('button', { name: /초대 코드/ }).click();
  const code = (await a.getByRole('dialog').innerText()).match(/\b[A-Z0-9]{8}\b/)[0];
  await a.getByRole('dialog').getByRole('button', { name: '닫기' }).click();
  const b = await join('나래', `/invite/${code}`);
  await b.getByRole('dialog', { name: '초대 코드로 참여하기' }).getByRole('button', { name: '그룹 참여하기' }).click();
  await expect(b.getByRole('heading', { name: '창밖 풍경' })).toBeVisible({ timeout: 15000 });
  await expect(a.getByText('나래', { exact: true })).toBeVisible({ timeout: 35000 });
  ok('join through the invite link; the owner sees it');

  await a.getByRole('button', { name: '내 그림 그리고 친구 그림 보기' }).click();
  await stroke(a, 0.3, '코발트 블루'); await stroke(a, 0.6, '치즈 주황');
  await save(a, true);
  await shot(a, 'a-room');
  ok('draw and save');

  await expect(b.getByText('제출하면 열려요')).toBeVisible({ timeout: 35000 });
  await expect(b.getByRole('button', { name: '가람의 그림 크게 보기' })).toHaveCount(0);
  ok('the friend sees a locked tile');

  await a.getByRole('button', { name: '내 그림 수정하기' }).click();
  await expect(a.getByRole('button', { name: '되돌리기' })).toBeEnabled();
  await stroke(a, 0.8, '코랄 레드');
  await save(a);
  ok('reopen with strokes and save a second revision');

  await b.getByRole('button', { name: '내 그림 그리고 친구 그림 보기' }).click();
  await stroke(b, 0.5, '코랄 레드');
  await save(b);
  const tile = b.getByRole('button', { name: '가람의 그림 크게 보기' });
  await expect(tile).toBeVisible();
  await tile.click();
  await expect.poll(() => b.getByAltText('가람의 그림').evaluate((img) => img.naturalWidth)).toBe(1024);
  await b.getByRole('button', { name: '과정 재생' }).click();
  await expect(b.locator('.replay-meta')).toContainText('100%', { timeout: 25000 });
  await shot(b, 'b-viewer');
  ok('submitting unlocks the picture and its shared process');

  await a.getByRole('button', { name: '가람의 그림 크게 보기' }).click();
  await a.getByRole('switch', { name: '그리는 과정 공개' }).click();
  await expect(a.getByText('나만 볼 수 있어요')).toBeVisible();
  await expect(b.getByRole('button', { name: '과정 재생' })).toHaveCount(0, { timeout: 35000 });
  ok('hiding the process removes it for the friend');

  await b.getByRole('button', { name: '인용' }).click();
  await b.getByLabel('메시지 입력').pressSequentially('색이 예쁘다');
  await b.getByRole('button', { name: '전송' }).click();
  await a.getByRole('button', { name: '닫기' }).click();
  await a.getByRole('button', { name: '그룹 채팅' }).click();
  await expect(a.getByText('색이 예쁘다')).toBeVisible({ timeout: 35000 });
  const began = Date.now();
  await a.getByLabel('메시지 입력').fill('고마워!');
  await a.getByRole('button', { name: '전송' }).click();
  await expect(b.getByText('고마워!')).toBeVisible({ timeout: 35000 });
  ok(`chat quote and live reply (${Date.now() - began} ms)`);
  await shot(b, 'b-chat');

  await b.goto(`${base}/`);
  await b.getByRole('button', { name: /프로필|계정/ }).first().click();
  await b.getByRole('button', { name: '계정 관리' }).click();
  await b.getByRole('button', { name: '회원 탈퇴' }).click();
  await b.getByRole('button', { name: '탈퇴하기' }).click();
  await expect(b.getByRole('tab', { name: '회원가입' })).toBeVisible({ timeout: 15000 });
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  expect(data.users.some((u) => u.email === emails[1])).toBe(false);
  ok('delete the account from the profile screen');
} catch (error) {
  failed = error;
  let i = 0;
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `/tmp/live-fail-${i++}.png` }).catch(() => {});
} finally {
  await browser.close(); await vite.close(); api.close(); api.closeAllConnections();
  // Remove whatever the run left behind, including its group and files.
  const admin = adminClient();
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const anon = (await import('@supabase/supabase-js')).createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  for (const user of data.users.filter((u) => emails.includes(u.email))) {
    const password = randomUUID();
    await admin.auth.admin.updateUserById(user.id, { password });
    const { data: login } = await anon.auth.signInWithPassword({ email: user.email, password });
    const answer = await deleteAccount(new Request('http://x/', { method: 'POST', body: '{}', headers: { authorization: `Bearer ${login.session.access_token}` } }));
    console.log('removed a test account', answer.status);
  }
}
process.env.CRON_SECRET ??= randomUUID();
const swept = await cleanup(new Request('http://x/', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
console.log('files removed', await swept.json());
console.log('browser errors:', problems.length ? problems : 'none');
if (failed) throw failed;
process.exit(0);
