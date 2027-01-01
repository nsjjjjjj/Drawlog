import { test, expect } from '@playwright/test';

const draw = async (page, y = 80) => {
  const box = await page.locator('canvas[aria-label="그리기 캔버스"]').boundingBox();
  await page.mouse.move(box.x + 40, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + y, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: '되돌리기' })).toBeEnabled();
};
const save = async (page) => {
  await page.getByRole('button', { name: '저장', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '그림 저장하기' });
  await dialog.getByRole('button', { name: '저장하기' }).click();
  return dialog;
};

test('typing key by key in a dialog keeps the focus in the field', async ({ page }) => {
  await page.goto('/?as=empty');
  await page.getByRole('button', { name: '새 그룹 만들기' }).click();
  const field = page.getByRole('dialog').getByLabel('그룹 이름');
  await field.click();
  await page.keyboard.type('weekend', { delay: 40 });
  await expect(field).toHaveValue('weekend');
  await expect(field).toBeFocused();
});

test('midnight does not close or reset a drawing in progress', async ({ page }) => {
  await page.goto('/groups/1/draw?as=locked&fail=saveDrawing:DRAWING_LOCKED');
  await draw(page);
  await page.evaluate(() => window.mockMidnight());
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: '되돌리기' })).toBeEnabled();
  const dialog = await save(page);
  await expect(dialog.getByRole('alert')).toContainText('날짜가 바뀌어');
  await expect(dialog.getByRole('button', { name: '다시 시도' })).toHaveCount(0);
  const file = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '이미지 저장' }).click();
  expect((await file).suggestedFilename()).toBe('drawlog-2027-01-10.png');
});

test('a conflicting edit keeps the drawing and explains', async ({ page }) => {
  await page.goto('/groups/1/draw?as=locked&fail=saveDrawing:DRAWING_CONFLICT');
  await draw(page);
  const dialog = await save(page);
  await expect(dialog.getByRole('alert')).toContainText('다른 곳에서 그림이 먼저 수정됐어요');
  await dialog.getByRole('button', { name: '취소' }).click();
  await expect(page.getByRole('button', { name: '되돌리기' })).toBeEnabled();
});

test('one layer opacity drag is one undo step', async ({ page }) => {
  await page.goto('/groups/1/draw?as=locked');
  await page.getByRole('button', { name: /레이어/ }).first().click();
  const slider = page.getByLabel('선택 레이어 불투명도');
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width - 8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(slider).not.toHaveValue('100');
  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect(slider).toHaveValue('100');
  await expect(page.getByRole('button', { name: '되돌리기' })).toBeDisabled();
});

test('the owner can show and hide the process after saving', async ({ page }) => {
  await page.goto('/groups/1?as=done');
  await page.getByRole('button', { name: '성준의 그림 크게 보기' }).click();
  const toggle = page.getByRole('switch', { name: '그리는 과정 공개' });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('나만 볼 수 있어요')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText(/2 \/ 3/)).toBeVisible();
  await expect(toggle).toHaveCount(0);
});

test('older chat loads even when a live refresh overtakes the first load', async ({ page }) => {
  await page.goto('/groups/1/chat?as=done&history');
  await page.getByRole('button', { name: '이전 메시지 더 보기' }).click();
  await expect(page.getByText('지난 대화 1')).toBeVisible();
  await expect(page.getByText('나도 궁금해')).toBeVisible();
  await expect(page.getByRole('button', { name: '이전 메시지 더 보기' })).toHaveCount(0);
});

test('going back from a past day returns to today, and chat remembers the day', async ({ page }) => {
  await page.goto('/groups/1?as=done');
  await expect(page.getByText('오늘의 주제', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: '이전 날짜' }).click();
  await expect(page.getByText('그날의 주제', { exact: false })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('오늘의 주제', { exact: false })).toBeVisible();
  await page.goForward();
  await page.getByRole('button', { name: '그룹 채팅' }).click();
  await expect(page).toHaveURL(/date=2027-01-09/);
});
