import { test, expect } from '@playwright/test';
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw err;
  });
  await page.goto('/e2e/index.html');
  await page.waitForFunction(() => window.engine);
});
test('rapid history and branching', async ({ page }) => {
  const rows = await page.evaluate(async () => {
    const read = () => [0.2, 0.4, 0.6, 0.8].map((y) => pixel(0.5, y)[0] < 100);
    line(0.2);
    line(0.4);
    line(0.6);
    engine.undo();
    engine.undo();
    const result = [read()];
    engine.redo();
    result.push(read());
    engine.redo();
    result.push(read());
    engine.undo();
    line(0.8);
    await new Promise(requestAnimationFrame);
    result.push(read(), state.canRedo);
    return result;
  });
  expect(rows).toEqual([
    [true, false, false, false],
    [true, true, false, false],
    [true, true, true, false],
    [true, true, false, true],
    false,
  ]);
});
test('highlighter, eraser and lossless document replay', async ({ page }) => {
  const result = await page.evaluate(async () => {
    engine.setTool({ tool: 'highlighter', width: 40, rgb: '#000000' });
    line(0.3, 2);
    line(0.7, 30);
    const colors = [pixel(0.5, 0.3), pixel(0.5, 0.7)];
    engine.setTool({ tool: 'eraser' });
    line(0.3);
    const white = pixel(0.5, 0.3);
    const before = c.toDataURL(),
      doc = engine.toDocument();
    engine.clear();
    engine.loadDocument(doc);
    const output = new Image();
    output.src = URL.createObjectURL(await engine.toBlob());
    await output.decode();
    return [colors, white, c.toDataURL() === before, output.width, output.height];
  });
  expect(result[0][0]).toEqual(result[0][1]);
  expect(result[0][0][0]).toBeCloseTo(173, 0);
  expect(result.slice(1)).toEqual([[255, 255, 255, 255], true, 1024, 1024]);
});
test('layer history', async ({ page }) => {
  expect(
    await page.evaluate(() => {
      line(0.5);
      const id = engine.addLayer();
      engine.setTool({ rgb: '#ff0000' });
      line(0.5);
      const read = () => pixel(0.5, 0.5)[0];
      const results = [read()];
      engine.moveLayer(id, 0);
      results.push(read());
      engine.undo();
      results.push(read());
      engine.redo();
      results.push(read());
      engine.setLayer(1, { visible: false });
      results.push(read());
      engine.undo();
      results.push(read());
      engine.redo();
      engine.removeLayer(id);
      results.push(pixel(0.5, 0.5)[1]);
      engine.undo();
      results.push(pixel(0.5, 0.5)[1]);
      engine.undo();
      engine.undo();
      engine.undo();
      engine.undo();
      results.push(state.layers.length);
      engine.redo();
      results.push(state.layers.length);
      engine.undo();
      results.push(engine.addLayer());
      return results;
    }),
  ).toEqual([255, 32, 255, 32, 255, 32, 255, 0, 1, 2, 3]);
});
test('cancel, capture loss, pinch and pen priority', async ({ page }) => {
  expect(
    await page.evaluate(() => {
      for (const type of ['cancel', 'lostpointercapture']) {
        fire('down', 0.1, 0.1);
        fire('move', 0.2, 0.2);
        fire(type, 0.2, 0.2);
        fire('up', 0.2, 0.2);
      }
      zoom();
      fire('down', 0.3, 0.3);
      fire('down', 0.4, 0.4, 2, 'pen', 0.25);
      fire('move', 0.5, 0.5, 2, 'pen', 0.75);
      fire('up', 0.6, 0.6, 2, 'pen', 0);
      fire('move', 0.8, 0.8);
      fire('up', 0.9, 0.9);
      const { ops } = engine.toDocument();
      return [ops.length, ops[0].points[0][2], ops[0].points.at(-1)[2], state.phase];
    }),
  ).toEqual([1, 256, 768, 'idle']);
});
test('image decode locks input', async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await page.route('**/slow.svg', async (route) => {
    await gate;
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="blue"/></svg>',
    });
  });
  expect(
    await page.evaluate(() => {
      window.pending = engine.loadImage('/slow.svg');
      line(0.5);
      return [state.phase, engine.toDocument().ops.length, pixel(0.5, 0.5)];
    }),
  ).toEqual(['loading', 0, [255, 255, 255, 255]]);
  release();
  expect(
    await page.evaluate(async () => {
      await pending;
      return [state.phase, pixel(0.5, 0.5), state.exportable];
    }),
  ).toEqual(['idle', [0, 0, 255, 255], false]);
});
for (const dpr of [1, 2, 3])
  test.describe('DPR ' + dpr, () => {
    test.use({ deviceScaleFactor: dpr, viewport: { width: 390, height: 844 } });
    test('rotation and pinch', async ({ page }) => {
      for (const step of [0, 1, 2]) {
        if (step === 1) await page.setViewportSize({ width: 844, height: 410 });
        const error = await page.evaluate((step) => {
          if (step === 2) zoom();
          const w = c.getBoundingClientRect().width;
          let max = 0;
          for (const x of [0.2, 0.5, 0.8])
            for (const y of [0.2, 0.5, 0.8]) {
              fire('down', x, y);
              fire('up', x, y);
              const [a, b] = engine.toDocument().ops.at(-1).points[0];
              const z = step === 2 ? 2 : 1;
              max = Math.max(
                max,
                w * Math.abs((a / 16384 - 0.5) * z + 0.5 - x),
                w * Math.abs((b / 16384 - 0.5) * z + 0.5 - y),
              );
              if (pixel(x, y)[0] > 200) throw Error('Missing dot');
            }
          return [max, c.width, Math.round(w * devicePixelRatio)];
        }, step);
        expect(error[0]).toBeLessThan(2);
        expect(error[1]).toBe(error[2]);
      }
    });
  });
test('landscape modal and native pointer', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/e2e/index.html?modal');
  await expect(page.getByTitle('저장')).toBeInViewport({ ratio: 1 });
  const box = await page.locator('canvas').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(390);
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 80);
  await page.mouse.up();
  await expect(page.getByTitle('뒤로')).toBeEnabled();
});
test('checkpoint undo latency', async ({ page, browserName }) => {
  const times = await page.evaluate(async () => {
    for (let i = 0; i < 500; i++) {
      if (i % 20 === 0) await new Promise(requestAnimationFrame);
      fire('down', 0.1, 0.5);
      fire('up', 0.2, 0.5);
    }
    const times = [];
    for (let i = 0; i < 40; i++) {
      const start = performance.now();
      engine.undo();
      times.push(performance.now() - start);
    }
    if (engine.toDocument().ops.length !== 460 || pixel(0.15, 0.5)[0] > 100)
      throw Error('checkpoint mismatch');
    return times.sort((a, b) => a - b);
  });
  console.log(browserName, 'undo ms median/p95/max', times[19], times[37], times[39]);
});
test('clipped paths share one undo boundary and preserve redo after cancellation', async ({ page }) => {
  expect(
    await page.evaluate(() => {
      fire('down', 0.2, 0.2);
      fire('move', 1.2, 0.2);
      fire('move', 1.2, 0.8);
      fire('up', 0.2, 0.8);
      const n = () => engine.toDocument().ops.length;
      const result = [n(), pixel(0.999, 0.5)[0]];
      engine.undo();
      result.push(n());
      fire('down', 0.1, 0.1);
      fire('cancel', 0.2, 0.2);
      engine.redo();
      result.push(n());
      return result;
    }),
  ).toEqual([2, 255, 0, 2]);
});
