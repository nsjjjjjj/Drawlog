import { test, expect } from '@playwright/test';
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.goto('/e2e/index.html');
  await page.waitForFunction(() => window.engine);
  await page.evaluate(async () => {
    window.api = await import('/src/drawing/index.js');
    window.tap = (x, y) => {
      fire('down', x, y);
      fire('up', x, y);
    };
    window.png = async () => {
      const image = new Image();
      image.src = URL.createObjectURL(await engine.toBlob());
      await image.decode();
      const out = document.createElement('canvas');
      out.width = out.height = 1024;
      out.getContext('2d').drawImage(image, 0, 0);
      URL.revokeObjectURL(image.src);
      return out.toDataURL();
    };
  });
});
test('every tool undo, redo, compressed round trip and playback at native resolution', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const check = (ok, msg) => {
      if (!ok) throw new Error(msg);
    };
    for (const [i, tool] of [
      'pen',
      'pencil',
      'highlighter',
      'marker',
      'watercolor',
      'eraser',
      'fill',
    ].entries()) {
      const before = await png();
      engine.setTool({ tool, width: 42, rgb: '#2459af' });
      if (tool === 'fill') tap(0.01, 0.01);
      else if (tool === 'eraser') line(0.12);
      else {
        fire('down', 0.1, 0.12 + i * 0.15, 5, 'pen', 0.18);
        fire('move', 0.4, 0.12 + i * 0.15, 5, 'pen', 0.62);
        fire('up', 0.9, 0.12 + i * 0.15, 5, 'pen', 1);
      }
      const after = await png();
      check(before !== after, tool + ' unchanged');
      engine.undo();
      check(before === (await png()), tool + ' undo');
      engine.redo();
      check(after === (await png()), tool + ' redo');
    }
    const second = engine.addLayer();
    engine.setTool({ tool: 'watercolor', width: 70, rgb: '#ff5500' });
    line(0.25);
    engine.setLayer(second, { opacity: 130 });
    const expected = await png();
    const blob = await api.encodeDocument(engine.toDocument());
    engine.loadDocument(await api.decodeDocument(blob));
    check(expected === (await png()), 'round trip');
    const canvas = document.createElement('canvas');
    let progress;
    const player = api.createPlayer({
      canvas,
      document: engine.toDocument(),
      onProgress: (p) => (progress = p),
    });
    player.seek(0.5);
    check(progress === 0.5 && canvas.toDataURL() !== expected, 'intermediate');
    player.seek(0.1);
    player.seek(1);
    check(canvas.toDataURL() === expected, 'final frame');
    player.destroy();
    return progress;
  });
  expect(result).toBe(1);
});
test('visible boundaries on a different layer, reference exclusion and full fill', async ({
  page,
  browserName,
}) => {
  const data = await page.evaluate(async () => {
    const photo = document.createElement('canvas');
    photo.width = photo.height = 1024;
    const ctx = photo.getContext('2d');
    ctx.fillStyle = 'red';
    ctx.fillRect(0, 0, 512, 1024);
    const blank = await png();
    engine.setReference(photo, { x: 0, y: 0, scale: 1, opacity: 1 });
    const r = c.getBoundingClientRect();
    const pick = (x, y) => engine.pickColor(x * r.width, y * r.height);
    const initial = [
      pixel(0.25, 0.5),
      pick(0.25, 0.5),
      engine.toDocument().ops.length,
      (await png()) === blank,
    ];
    engine.setTool({ tool: 'fill', rgb: '#00aa77' });
    const start = performance.now();
    tap(0.2, 0.2);
    const ms = performance.now() - start;
    const full = [pick(0.9, 0.2), engine.toDocument().ops[0].runs.length];
    engine.undo();
    engine.setReference(null);
    engine.setTool({ tool: 'pen', width: 12, rgb: '#000000', smoothing: 0 });
    fire('down', 0.25, 0.25);
    for (const [x, y] of [
      [0.75, 0.25],
      [0.75, 0.75],
      [0.25, 0.75],
    ])
      fire('move', x, y);
    fire('up', 0.25, 0.25);
    const second = engine.addLayer();
    engine.setTool({ tool: 'fill', rgb: '#ff3300' });
    tap(0.5, 0.5);
    const colors = [pick(0.5, 0.5), pick(0.1, 0.5), pick(0.25, 0.5), pick(0.257, 0.5)];
    engine.setLayer(second, { visible: false });
    colors.push(pick(0.5, 0.5));
    engine.setLayer(1, { visible: false });
    engine.setLayer(second, { visible: true });
    tap(0.1, 0.1);
    colors.push(pick(0.9, 0.5));
    return { initial, full, ms, colors };
  });
  expect(data.initial).toEqual([[255, 0, 0, 255], '#ffffff', 0, true]);
  expect(data.full).toEqual(['#00aa77', 1024]);
  expect(data.colors).toEqual(['#ff3300', '#ffffff', '#000000', '#ff3300', '#ffffff', '#ff3300']);
  console.log(browserName, 'full fill ms', data.ms);
});
test('join survives document restore and invalid player input cannot clear a canvas', async ({
  page,
}) => {
  expect(
    await page.evaluate(() => {
      fire('down', 0.2, 0.2);
      fire('move', 1.2, 0.2);
      fire('move', 1.2, 0.8);
      fire('up', 0.2, 0.8);
      const doc = engine.toDocument();
      engine.loadDocument(doc);
      engine.undo();
      const n = engine.toDocument().ops.length;
      engine.redo();
      const before = c.toDataURL();
      doc.ops.push({ op: 'clear', layer: 100 });
      let rejected = false;
      try {
        api.createPlayer({ canvas: c, document: doc });
      } catch (error) {
        rejected = error instanceof TypeError;
      }
      return [doc.ops[1].join, n, engine.toDocument().ops.length, rejected, c.toDataURL() === before];
    }),
  ).toEqual([true, 0, 2, true, true]);
});
test('playback respects pause, visibility and a short duration', async ({ page }) => {
  const result = await page.evaluate(async () => {
    line(0.3);
    line(0.5);
    const canvas = document.createElement('canvas');
    let hidden = false,
      progress = 0;
    Object.defineProperty(document, 'hidden', { get: () => hidden, configurable: true });
    const visible = (value) => {
      hidden = !value;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let done;
    const finished = new Promise((resolve) => (done = resolve));
    const player = api.createPlayer({
      canvas,
      document: engine.toDocument(),
      maxDuration: 0.2,
      onProgress: (p) => {
        progress = p;
        if (p === 1) done();
      },
    });
    player.play();
    player.pause();
    await wait(60);
    const paused = progress;
    visible(false);
    player.play();
    await wait(250);
    const background = progress;
    const start = performance.now();
    visible(true);
    await finished;
    const elapsed = performance.now() - start;
    player.destroy();
    return { paused, background, elapsed, progress };
  });
  expect(result.paused).toBe(0);
  expect(result.background).toBe(0);
  expect(result.progress).toBe(1);
  expect(result.elapsed).toBeLessThan(480);
});
test('draft batching, key isolation, base blob, deletion and quota failure', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const drafts = await import('/src/drawing/drafts.js');
    const a = { userId: 'a', groupId: '123', topicId: 'today' },
      b = { ...a, userId: 'b' },
      c = { ...a, topicId: 'next' };
    const doc = engine.toDocument();
    const save = (key, revision) =>
      drafts.save(key, { document: doc, revision, reference: new Blob(['secret']) });
    const promises = [save(a, 1), save(a, 2), save(b, 3), save(c, 4)];
    await drafts.flush();
    await Promise.all(promises);
    const first = await drafts.load(a);
    await drafts.clearUser('a');
    const remaining = [await drafts.load(a), await drafts.load(c), (await drafts.load(b)).revision];
    const base = await engine.toBlob();
    const original = drafts.save(a, { document: { ...doc, base: true }, base, revision: 5 });
    await drafts.flush();
    await original;
    const size = (await drafts.load(a)).base.size;
    await drafts.remove(a);
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('quota', 'QuotaExceededError');
    };
    const failed = await Promise.allSettled([save(b, 7), drafts.flush()]);
    IDBObjectStore.prototype.put = put;
    return [
      first.revision,
      Object.keys(first).sort(),
      remaining,
      size === base.size,
      await drafts.load(a),
      failed.map((x) => x.reason.name),
      (await drafts.load(b)).revision,
    ];
  });
  expect(result).toEqual([
    2,
    ['document', 'revision'],
    [null, null, 3],
    true,
    null,
    ['QuotaExceededError', 'QuotaExceededError'],
    3,
  ]);
});
test('brush sheet and pressure response', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 1024, height: 850 });
  const density = await page.evaluate(() => {
    c.style.cssText = 'width:1024px;height:1024px;display:block';
    engine.pickColor(0, 0);
    engine.resetView();
    const tools = ['pen', 'pencil', 'marker', 'watercolor', 'highlighter'];
    const ops = tools.map((tool, i) => ({
      op: 'stroke',
      layer: 1,
      tool,
      seed: 12345,
      width: 72,
      opacity: [255, 255, 166, 190, 82][i],
      rgb: '#285bb8',
      points: Array.from({ length: 181 }, (_, j) => [
        16 * (194 + 4 * j),
        Math.round(16 * (147 + i * 148 + 30 * Math.sin(j / 15))),
        Math.round(90 + (934 * j) / 180),
        j * 3,
      ]),
    }));
    engine.loadDocument({ ...engine.toDocument(), ops });
    const sheet = document.createElement('canvas');
    sheet.width = 1024;
    sheet.height = 850;
    const ctx = sheet.getContext('2d');
    ctx.drawImage(c, 0, 0);
    ctx.fillStyle = '#1a2c4b';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('Drawlog    /    Brush study', 45, 51);
    ctx.font = '16px sans-serif';
    ctx.fillText('PRESSURE     9%   →   100%', 735, 50);
    for (const [i, name] of tools.entries()) {
      ctx.fillStyle = '#17294b';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText(name[0].toUpperCase() + name.slice(1), 45, 154 + i * 148);
      ctx.fillStyle = '#d6e0ec';
      ctx.fillRect(44, 74 + i * 148, 936, 1);
    }
    document.body.append(sheet);
    c.style.display = 'none';
    const ink = (x) =>
      ctx
        .getImageData(x, 230, 140, 130)
        .data.reduce((sum, n, i) => sum + (i % 4 === 0 ? 255 - n : 0), 0);
    return [ink(210), ink(745)];
  });
  expect(density[0]).toBeGreaterThan(0);
  expect(density[1]).toBeGreaterThan(density[0] * 2);
  if (browserName === 'chromium' && process.env.BRUSH_SHEET)
    await page.locator('canvas').last().screenshot({ path: process.env.BRUSH_SHEET });
});
test('persistent base restore, compressed file rejection and document limits', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const drafts = await import('/src/drawing/drafts.js');
    const key = { userId: 1, groupId: 2, topicId: 3 };
    line(0.5);
    const base = await engine.toBlob();
    await engine.loadImage(base);
    line(0.7);
    const image = await png();
    const write = drafts.save(key, { document: engine.toDocument(), base, revision: 'v1' });
    await drafts.flush();
    await write;
    const saved = await drafts.load(key);
    engine.clear();
    await engine.loadImage(saved.base);
    engine.loadDocument(saved.document);
    const exact = image === (await png());
    const clean = { ...saved.document, base: false, ops: [] };
    const blobs = [new Blob(['invalid']), new Blob([new Uint8Array(768 * 1024 + 1)])];
    for (const json of [
      ' '.repeat(4194304) + JSON.stringify(clean),
      JSON.stringify({ ...clean, ops: [{ op: 'clear', layer: 2 }] }),
    ]) {
      const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
      blobs.push(await new Response(stream).blob());
    }
    const failures = await Promise.allSettled(blobs.map(api.decodeDocument));
    return [exact, state.exportable, failures.map((r) => r.status)];
  });
  expect(result).toEqual([true, false, Array(4).fill('rejected')]);
});
