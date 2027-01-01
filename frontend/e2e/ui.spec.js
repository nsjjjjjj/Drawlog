import { test, expect } from '@playwright/test';

async function assertNoHorizontalOverflow(page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `overflow: scrollWidth=${scrollWidth} > innerWidth=${innerWidth}`).toBeLessThanOrEqual(
    innerWidth + 1,
  );
}

async function assertMinTouchTargets(page, selector = 'button') {
  const violations = await page.evaluate((sel) => {
    const els = [...document.querySelectorAll(sel)];
    const bad = [];
    for (const el of els) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.width < 43.5 || rect.height < 43.5) {
        bad.push({
          text: (el.innerText || el.getAttribute('aria-label') || el.className).trim().slice(0, 40),
          w: Math.round(rect.width * 10) / 10,
          h: Math.round(rect.height * 10) / 10,
        });
      }
    }
    return bad;
  }, selector);
  expect(violations, `Touch targets smaller than 44px: ${JSON.stringify(violations)}`).toEqual([]);
}

test.describe('Auth, Invite Link & Groups', () => {
  test('login error, signup with nickname, and /invite/{code} flow', async ({ page }) => {
    await page.goto('/invite/JOIN2345?as=guest');
    await expect(page.getByText('Drawlog')).toBeVisible();
    await expect(page.getByText('초대 링크로 오셨어요')).toBeVisible();
    // Ensure Kakao / Google login buttons do NOT exist
    await expect(page.getByText('카카오')).toHaveCount(0);
    await expect(page.getByText('Google')).toHaveCount(0);

    // Wrong password error
    await page.getByLabel('이메일').fill('test@example.com');
    await page.getByLabel('비밀번호').fill('wrong1');
    await page.getByRole('button', { name: '로그인', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('맞지 않습니다');

    // Switch to signup and sign up with nickname
    await page.getByRole('tab', { name: '회원가입' }).click();
    await page.getByLabel('닉네임').fill('새친구');
    await page.getByLabel('이메일').fill('new@example.com');
    await page.getByLabel('비밀번호').fill('secret123');
    await page.getByRole('button', { name: '가입하고 시작하기' }).click();

    // After signup, invite modal opens with JOIN2345 prefilled
    const dialog = page.getByRole('dialog', { name: '초대 코드로 참여하기' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('초대 코드 (8자리)')).toHaveValue('JOIN2345');
    await dialog.getByRole('button', { name: '그룹 참여하기' }).click();

    // Lands in joined group room
    await expect(page.getByRole('button', { name: /새로 들어온 그룹 메뉴 열기/ })).toBeVisible();
  });

  test('create group and join group from lobby', async ({ page }) => {
    await page.goto('/?as=empty');
    await expect(page.getByText('아직 참여 중인 그룹이 없어요')).toBeVisible();

    // Create group
    await page.getByRole('button', { name: '새 그룹 만들기' }).click();
    const createDialog = page.getByRole('dialog', { name: '새 그룹 만들기' });
    await createDialog.getByLabel('그룹 이름').fill('주말 드로잉');
    await createDialog.getByRole('button', { name: '8', exact: true }).click();
    await createDialog.getByLabel('첫 주제 (선택)').fill('창밖 풍경');
    await createDialog.getByRole('button', { name: '그룹 만들기' }).click();

    await expect(page.getByRole('button', { name: /주말 드로잉 메뉴 열기/ })).toBeVisible();

    // Back to lobby and join group with 8-char code
    await page.getByRole('button', { name: '로비로 돌아가기' }).click();
    await expect(page.getByText('주말 드로잉')).toBeVisible();

    // Invalid code shows error
    await page.getByLabel('초대 코드로 들어가기').fill('BADCODE1');
    await page.getByRole('button', { name: '참여', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('초대코드를 찾을 수 없습니다');

    // Valid code joins
    await page.getByLabel('초대 코드로 들어가기').fill('JOIN2345');
    await page.getByRole('button', { name: '참여', exact: true }).click();
    await expect(page.getByRole('button', { name: /새로 들어온 그룹 메뉴 열기/ })).toBeVisible();
  });
});

test.describe('Locked -> Draw -> Save -> Unlock & Date Selection', () => {
  test('selects today even when only yesterday has records, then draws and unlocks feed', async ({ page }) => {
    await page.goto('/groups/1?as=locked');

    // Even though mock getFeedDates returns only ['2027-01-08', '2027-01-09'] while locked,
    // today (2027-01-10 -> 1월 10일) must be selected!
    await expect(page.getByRole('button', { name: '날짜 선택 달력 열기' })).toContainText('1월 10일');
    await expect(page.getByRole('heading', { name: '비 오는 날의 고양이' })).toBeVisible();

    // Calendar includes yesterday (9) and ALWAYS today (10)
    await page.getByRole('button', { name: '날짜 선택 달력 열기' }).click();
    const cal = page.getByRole('dialog', { name: '날짜 선택 달력' });
    await expect(cal.getByRole('button', { name: /1월 9일/ })).toBeEnabled();
    await expect(cal.getByRole('button', { name: /1월 10일.*오늘/ })).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(cal).toHaveCount(0);

    // Locked friend tiles are neutral with lock (no friend <img> leaked)
    await expect(page.getByLabel('하늘의 그림 잠김')).toBeVisible();
    await expect(page.getByLabel('하늘의 그림 잠김').locator('img')).toHaveCount(0);

    // Open Studio
    await page.getByRole('button', { name: '내 그림 그리고 친구 그림 보기' }).click();
    const canvas = page.locator('canvas[aria-label="그리기 캔버스"]');
    await expect(canvas).toBeVisible();

    // Draw a stroke
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.35);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.65, { steps: 6 });
    await page.mouse.up();

    // Undo / Redo works
    const undoBtn = page.getByRole('button', { name: '되돌리기' });
    const redoBtn = page.getByRole('button', { name: '다시 실행' });
    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
    await expect(redoBtn).toBeEnabled();
    await redoBtn.click();

    // Layers panel uses numbered names only ("레이어 1", "레이어 2")
    await page.getByRole('button', { name: /레이어/ }).click();
    await expect(page.getByText('레이어 1')).toBeVisible();
    await page.getByRole('button', { name: /추가/ }).click();
    await expect(page.getByText('레이어 2')).toBeVisible();
    await page.getByRole('button', { name: '완료' }).click();

    // Trace panel has NO rotation slider
    await page.getByRole('button', { name: /사진/ }).click();
    await expect(page.getByText('참고 사진은 그릴 때만 보이며 저장할 때 포함되지 않아요.')).toBeVisible();
    await expect(page.getByText('회전')).toHaveCount(0);
    await page.getByRole('button', { name: '완료' }).click();

    // Save modal shows "그리는 과정 공개" switch (default OFF) + explanation
    await page.getByRole('button', { name: '저장' }).click();
    const saveDialog = page.getByRole('dialog', { name: '그림 저장하기' });
    await expect(saveDialog).toBeVisible();
    const shareSwitch = saveDialog.getByRole('switch', { name: '그리는 과정 공개' });
    await expect(shareSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(saveDialog.getByText('지운 선도 재생에 보일 수 있어요')).toBeVisible();

    await saveDialog.getByRole('button', { name: '저장하기' }).click();

    // Feed unlocks and displays friend drawings!
    await expect(page.getByRole('button', { name: '하늘의 그림 크게 보기' })).toBeVisible();
    await expect(page.getByRole('button', { name: '성준의 그림 크게 보기' })).toBeVisible();
    await expect(page.getByRole('button', { name: '내 그림 수정하기' })).toBeVisible();
  });
});

test.describe('Stage 3 Studio & Viewer Integration', () => {
  test('all brushes, fill, eyedropper pickColor, and layers', async ({ page }) => {
    await page.goto('/groups/1/draw?as=locked');
    const canvas = page.locator('canvas[aria-label="그리기 캔버스"]');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();

    const drawHorizontal = async (yFrac) => {
      await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * yFrac);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * yFrac, { steps: 5 });
      await page.mouse.up();
    };

    // Draw with Cobalt Blue pen first so eyedropper can sample it
    await page.getByRole('button', { name: '코발트 블루' }).click();
    await drawHorizontal(0.15);

    // Pencil, Marker, Watercolor, Highlighter, Eraser
    for (const [toolName, y] of [
      ['연필', 0.28],
      ['마커', 0.4],
      ['수채', 0.52],
      ['형광펜', 0.64],
      ['지우개', 0.64],
    ]) {
      await page.getByRole('button', { name: toolName, exact: true }).click();
      await drawHorizontal(y);
    }

    // Fill tool on lower area with warm yellow
    await page.getByRole('button', { name: '따뜻한 노랑' }).click();
    await page.getByRole('button', { name: '채우기', exact: true }).click();
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.85);

    // Verify yellow pixel filled at bottom center
    const filledPixel = await page.evaluate(() => {
      const c = document.querySelector('canvas[aria-label="그리기 캔버스"]');
      const d = c.getContext('2d').getImageData(Math.floor(c.width * 0.5), Math.floor(c.height * 0.85), 1, 1).data;
      return [d[0], d[1], d[2]];
    });
    expect(filledPixel[0]).toBeGreaterThan(220);
    expect(filledPixel[1]).toBeGreaterThan(160);
    expect(filledPixel[2]).toBeLessThan(80);

    // Eyedropper samples the Cobalt Blue line at y=0.15
    await page.getByRole('button', { name: '스포이드', exact: true }).click();
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.15);
    await expect(page.getByRole('button', { name: '코발트 블루' })).toHaveAttribute('aria-pressed', 'true');

    // Layers: add up to 3, reorder, toggle visibility, delete
    await page.getByRole('button', { name: /레이어/ }).click();
    await page.getByRole('button', { name: /추가/ }).click();
    await page.getByRole('button', { name: /추가/ }).click();
    await expect(page.getByRole('button', { name: /최대/ })).toBeDisabled();
    await page.getByRole('button', { name: '레이어 3 아래로 이동' }).click();
    await page.getByRole('button', { name: '레이어 3 표시 전환' }).click();
    await page.getByRole('button', { name: '레이어 3 삭제' }).click();
    await expect(page.getByText('2 / 3 · 최대 3개')).toBeVisible();
  });

  test('reference photo setReference, drag to move, hide, and remove', async ({ page }) => {
    await page.goto('/groups/1/draw?as=locked');
    const canvas = page.locator('canvas[aria-label="그리기 캔버스"]');
    await expect(canvas).toBeVisible();

    const readCenter = () =>
      page.evaluate(() => {
        const c = document.querySelector('canvas[aria-label="그리기 캔버스"]');
        const d = c.getContext('2d').getImageData(Math.floor(c.width * 0.5), Math.floor(c.height * 0.5), 1, 1).data;
        return [d[0], d[1], d[2]];
      });

    // Starts pure white
    expect(await readCenter()).toEqual([255, 255, 255]);

    await page.getByRole('button', { name: /사진/ }).click();
    // 1x1 solid red PNG buffer
    const redPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    await page.locator('input[aria-label="참고 사진 파일 선택"]').setInputFiles({
      name: 'ref.png',
      mimeType: 'image/png',
      buffer: redPng,
    });

    await expect(page.getByRole('switch', { name: '참고 사진 표시' })).toHaveAttribute('aria-checked', 'true');
    // Reference photo tints the white canvas (green channel drops below 230 from 255)
    await expect.poll(async () => (await readCenter())[1]).toBeLessThan(230);

    // Drag photo on canvas to the right -> left edge becomes white again
    const overlay = page.locator('.canvas-overlay-layer.trace-drag');
    const box = await overlay.boundingBox();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 4 });
    await page.mouse.up();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const c = document.querySelector('canvas[aria-label="그리기 캔버스"]');
          return c.getContext('2d').getImageData(Math.floor(c.width * 0.1), Math.floor(c.height * 0.5), 1, 1).data[1];
        }),
      )
      .toBe(255);

    // Hide reference -> canvas returns to white
    await page.getByRole('switch', { name: '참고 사진 표시' }).click();
    await expect.poll(async () => (await readCenter())[1]).toBe(255);

    // Remove reference
    await page.getByRole('button', { name: '제거' }).click();
    await expect(page.getByRole('button', { name: '참고 사진 고르기' })).toBeVisible();
  });

  test('draft recovery on reload and clearUser on logout', async ({ page }) => {
    await page.goto('/groups/1/draw?as=locked');
    const canvas = page.locator('canvas[aria-label="그리기 캔버스"]');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();

    // Draw stroke
    await page.getByRole('button', { name: '코발트 블루' }).click();
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByRole('button', { name: '되돌리기' })).toBeEnabled();

    // Wait briefly for 120ms debounced IndexedDB draft write
    await page.waitForTimeout(300);

    // Reload page -> draft should recover automatically!
    await page.reload();
    await expect(page.getByText('임시 저장한 그림을 불러왔어요.')).toBeVisible();
    await expect(page.getByRole('button', { name: '되돌리기' })).toBeEnabled();

    // Navigate back to lobby and logout -> clearUser(userId) clears IndexedDB drafts
    await page.goto('/?as=locked');
    await page.getByRole('button', { name: '내 계정' }).click();
    await page.getByRole('button', { name: '계정 관리' }).click();
    await page.getByRole('button', { name: '로그아웃' }).click();
    await expect(page.getByRole('button', { name: '로그인', exact: true })).toBeVisible();

    const remainingDrafts = await page.evaluate(async () => {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open('drawlog-drafts', 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction('drafts', 'readonly');
          const countReq = tx.objectStore('drafts').count();
          countReq.onsuccess = () => resolve(countReq.result);
          countReq.onerror = () => reject(countReq.error);
        };
      });
    });
    expect(remainingDrafts).toBe(0);
  });

  test('save with process sharing, re-edit lossless strokes, and replay in Viewer', async ({ page }) => {
    await page.goto('/groups/1/draw?as=locked');
    const canvas = page.locator('canvas[aria-label="그리기 캔버스"]');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();

    // Draw stroke and save WITH process sharing enabled
    await page.getByRole('button', { name: '코발트 블루' }).click();
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.4, { steps: 6 });
    await page.mouse.up();

    await page.getByRole('button', { name: '저장' }).click();
    const saveDialog = page.getByRole('dialog', { name: '그림 저장하기' });
    const shareSwitch = saveDialog.getByRole('switch', { name: '그리는 과정 공개' });
    await expect(shareSwitch).toBeEnabled();
    await shareSwitch.click();
    await expect(shareSwitch).toHaveAttribute('aria-checked', 'true');
    await saveDialog.getByRole('button', { name: '저장하기' }).click();

    await expect(page.getByRole('button', { name: '내 그림 수정하기' })).toBeVisible();

    // Re-edit: lossless document loaded -> Undo is immediately enabled!
    await page.getByRole('button', { name: '내 그림 수정하기' }).click();
    await expect(page.locator('canvas[aria-label="그리기 캔버스"]')).toBeVisible();
    await expect(page.getByRole('button', { name: '되돌리기' })).toBeEnabled();

    // Add second stroke and save again
    const box2 = await page.locator('canvas[aria-label="그리기 캔버스"]').boundingBox();
    await page.getByRole('button', { name: '코랄 레드' }).click();
    await page.mouse.move(box2.x + box2.width * 0.2, box2.y + box2.height * 0.65);
    await page.mouse.down();
    await page.mouse.move(box2.x + box2.width * 0.8, box2.y + box2.height * 0.65, { steps: 6 });
    await page.mouse.up();

    await page.getByRole('button', { name: '저장' }).click();
    const saveDialog2 = page.getByRole('dialog', { name: '그림 저장하기' });
    await saveDialog2.getByRole('switch', { name: '그리는 과정 공개' }).click();
    await saveDialog2.getByRole('button', { name: '저장하기' }).click();
    await expect(page.getByRole('button', { name: '성준의 그림 크게 보기' })).toBeVisible();

    // Open Viewer and play process replay!
    await page.getByRole('button', { name: '성준의 그림 크게 보기' }).click();
    const playBtn = page.getByRole('button', { name: '과정 재생' });
    await expect(playBtn).toBeEnabled();
    await playBtn.click();

    await expect(page.locator('canvas[aria-label="그리기 과정 재생 화면"]')).toBeVisible();
    // Replay progresses to 100%
    await expect(page.locator('.replay-meta')).toContainText('100%', { timeout: 5000 });
  });
});

test.describe('Viewer Navigation, Chat, and Vote', () => {
  test('viewer prev/next via buttons, keyboard, and swipe, with no speed button', async ({ page }) => {
    await page.goto('/groups/1?as=done');
    await page.getByRole('button', { name: '성준의 그림 크게 보기' }).click();

    await expect(page.getByText('성준 (나)')).toBeVisible();
    await expect(page.getByText(/1 \/ 3/)).toBeVisible();
    // No replay speed button
    await expect(page.getByText('2x')).toHaveCount(0);

    // Next via mobile button
    await page.getByRole('button', { name: '다음 그림 (모바일)' }).click();
    await expect(page.getByText('하늘', { exact: true })).toBeVisible();
    await expect(page.getByText(/2 \/ 3/)).toBeVisible();

    // Next via keyboard ArrowRight
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText('민지', { exact: true })).toBeVisible();
    await expect(page.getByText(/3 \/ 3/)).toBeVisible();

    // Prev via keyboard ArrowLeft
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByText('하늘', { exact: true })).toBeVisible();

    // Swipe left -> next drawing
    const stage = page.locator('.viewer-stage');
    const box = await stage.boundingBox();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.5, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByText('민지', { exact: true })).toBeVisible();

    // Close via Escape
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: '비 오는 날의 고양이' })).toBeVisible();
  });

  test('chat quote, reply, and delete own message', async ({ page }) => {
    await page.goto('/groups/1?as=done');

    // Quote drawing from gallery into chat
    await page.getByRole('button', { name: '하늘 그림 채팅에 인용' }).click();
    await expect(page.getByText('하늘의 그림 인용')).toBeVisible();
    await page.getByLabel('메시지 입력').fill('색감이 정말 좋아요');
    await page.getByRole('button', { name: '전송' }).click();
    await expect(page.getByText('색감이 정말 좋아요')).toBeVisible();

    // Reply to a message
    await page.getByRole('button', { name: '하늘 메시지에 답장' }).first().click();
    await expect(page.getByText('하늘에게 답장')).toBeVisible();
    await page.getByLabel('메시지 입력').fill('저도 동의해요!');
    await page.getByRole('button', { name: '전송' }).click();
    await expect(page.getByText('저도 동의해요!')).toBeVisible();

    // Delete own message
    const beforeDelete = await page.getByText('저도 동의해요!').count();
    expect(beforeDelete).toBe(1);
    await page.getByRole('button', { name: '내 메시지 삭제' }).last().click();
    await expect(page.getByText('저도 동의해요!')).toHaveCount(0);
  });

  test('topic vote, revote, propose, edit, delete without voter avatars', async ({ page }) => {
    await page.goto('/groups/1?as=done');
    // Vote icon should NOT be in topbar; go via link below topic
    await page.getByRole('button', { name: '내일 주제 정하기' }).click();

    const opt1 = page.getByRole('radio', { name: /우주에서 먹는 라면/ });
    const opt2 = page.getByRole('radio', { name: /아주 커다란 고양이/ });
    await expect(opt1).toContainText('2표');
    await expect(opt2).toContainText('1표');
    // No voter avatars inside vote options
    await expect(page.locator('.vote-option .avatar')).toHaveCount(0);

    // Vote on option 1
    await opt1.click();
    await expect(opt1).toHaveAttribute('aria-checked', 'true');
    await expect(opt1).toContainText('3표');

    // Revote on option 2
    await opt2.click();
    await expect(opt2).toHaveAttribute('aria-checked', 'true');
    await expect(opt2).toContainText('2표');
    await expect(opt1).toContainText('2표');

    // Propose a new topic, edit it, and delete it
    await page.getByLabel('새 주제 제안하기').fill('새벽 편의점 창가');
    await page.getByRole('button', { name: '제안', exact: true }).click();
    await expect(page.getByRole('radio', { name: /새벽 편의점 창가/ })).toBeVisible();

    await page.getByRole('button', { name: '제안 주제 수정' }).click();
    await page.getByLabel('제안 주제 수정').fill('비 온 뒤 무지개');
    await page.getByRole('button', { name: '저장', exact: true }).click();
    await expect(page.getByRole('radio', { name: /비 온 뒤 무지개/ })).toBeVisible();

    await page.getByRole('button', { name: '제안 주제 삭제' }).click();
    const delDialog = page.getByRole('dialog', { name: '제안 주제 삭제' });
    await delDialog.getByRole('button', { name: '삭제', exact: true }).click();
    await expect(page.getByRole('radio', { name: /비 온 뒤 무지개/ })).toHaveCount(0);
  });
});

test.describe('Failures, Retries & Drawing Preservation', () => {
  test('listGroups failure shows retry state', async ({ page }) => {
    await page.goto('/?as=locked&fail=listGroups');
    await expect(page.getByRole('alert')).toContainText('연결에 문제가 있습니다');
    await expect(page.getByRole('button', { name: '다시 시도' })).toBeVisible();
  });

  test('saveDrawing failure preserves drawing and shows rescue & retry', async ({ page }) => {
    await page.goto('/groups/1?as=locked&fail=saveDrawing');
    await page.getByRole('button', { name: '내 그림 그리고 친구 그림 보기' }).click();

    const canvas = page.locator('canvas[aria-label="그리기 캔버스"]');
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 120, { steps: 4 });
    await page.mouse.up();

    await page.getByRole('button', { name: '저장' }).click();
    const saveDialog = page.getByRole('dialog', { name: '그림 저장하기' });
    await saveDialog.getByRole('button', { name: '저장하기' }).click();

    // Error shown, dialog stays open, retry & local image rescue offered, canvas still alive
    await expect(saveDialog.getByRole('alert')).toContainText('연결에 문제가 있습니다');
    await expect(saveDialog.getByRole('button', { name: '다시 시도' })).toBeVisible();
    await expect(saveDialog.getByRole('button', { name: '이미지 저장' })).toBeVisible();
    await saveDialog.getByRole('button', { name: '취소' }).click();
    await expect(page.getByRole('button', { name: '되돌리기' })).toBeEnabled();

    // Closing with unsaved drawing asks confirmation
    await page.getByRole('button', { name: '닫기' }).click();
    await expect(page.getByRole('dialog', { name: '저장하지 않고 닫을까요?' })).toBeVisible();
  });
});

test.describe('Responsive Layout, Overflow, Viewport Visibility & 44px Targets', () => {
  const viewports = [
    { name: '390x844', width: 390, height: 844 },
    { name: '844x390', width: 844, height: 390 },
    { name: '1280x800', width: 1280, height: 800 },
  ];

  for (const vp of viewports) {
    test(`layout, touch targets, and studio controls in ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // Lobby
      await page.goto('/?as=locked');
      await expect(page.getByText('그림 친구들')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await assertMinTouchTargets(page);

      // Unlocked Room (PC should show docked chat!)
      await page.goto('/groups/1?as=done');
      await expect(page.getByRole('heading', { name: '비 오는 날의 고양이' })).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await assertMinTouchTargets(page);
      if (vp.width >= 1024) {
        await expect(page.locator('.room-docked-chat')).toBeVisible();
      }

      // Studio
      await page.getByRole('button', { name: '내 그림 수정하기' }).click();
      await expect(page.locator('canvas[aria-label="그리기 캔버스"]')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await expect(page.getByRole('button', { name: '저장' })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: '되돌리기' })).toBeInViewport({ ratio: 1 });
      await assertMinTouchTargets(page);
    });
  }
});
