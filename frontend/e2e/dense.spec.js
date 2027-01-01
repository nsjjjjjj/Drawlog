import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
test('500 full width strokes stay exportable, including checkpoint fallback and branching', async ({
  page,
  browserName,
}) => {
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.goto('/e2e/index.html');
  await page.waitForFunction(() => window.engine);
  const data = await page.evaluate(async () => {
    const { encodeDocument } = await import('/src/drawing/index.js');
    for (let i = 0; i < 500; i++) {
      if (i % 20 === 0) await new Promise(requestAnimationFrame);
      const y = (i + 0.5) / 500;
      fire('down', 0, y);
      for (let j = 1; j < 16; j++) fire('move', j / 16, y);
      fire('up', 1, y);
    }
    const doc = engine.toDocument(),
      blob = await encodeDocument(doc);
    const before = c.toDataURL();
    const times = [];
    for (let i = 0; i < 40; i++) {
      const t = performance.now();
      engine.undo();
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    const blank = pixel(0.5, 0.98)[0];
    for (let i = 0; i < 40; i++) engine.redo();
    const same = before === c.toDataURL();
    for (let i = 0; i < 41; i++) engine.undo();
    engine.setTool({ rgb: '#00aa55' });
    line(0.99);
    const check = c.toDataURL();
    engine.undo();
    engine.redo();
    return {
      same,
      branch: check === c.toDataURL() && !state.canRedo,
      blank,
      exportable: state.exportable,
      strokes: doc.ops.length,
      points: doc.ops.reduce((n, s) => n + s.points.length, 0),
      json: JSON.stringify(doc).length,
      gzip: blob.size,
      median: times[19],
      p95: times[37],
      max: times[39],
    };
  });
  console.log(
    browserName,
    JSON.stringify(data),
    process.platform === 'linux' ? readFileSync('/proc/loadavg', 'utf8') : '',
  );
  expect(data).toMatchObject({
    same: true,
    branch: true,
    blank: 255,
    exportable: true,
    strokes: 500,
    points: 1000,
  });
});
