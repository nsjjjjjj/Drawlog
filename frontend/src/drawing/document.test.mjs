import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { smooth, simplify } from './input.js';
import { header, validateDocument, encodeDocument, decodeDocument, limits } from './document.js';
import { flood } from './fill.js';
const stroke = {
  op: 'stroke',
  layer: 1,
  tool: 'pen',
  rgb: '#234678',
  seed: 9,
  opacity: 200,
  width: 8,
  points: [
    [0, 0, 1024, 0],
    [16384, 16384, 1024, 100],
  ],
};
const doc = (...ops) => ({ ...header, ops });
test('simplification keeps pressure and geometry within tolerance', () => {
  const path = Array.from({ length: 1025 }, (_, x) => [x, 400 + 30 * Math.sin(x / 50), 1024, x]);
  const vertices = simplify(path);
  assert.ok(vertices.length < 100);
  for (const [x, y] of path) {
    const end = vertices.findIndex((p) => p[0] >= x * 16);
    if (!end) continue;
    const [a, b] = vertices[end - 1],
      [c, d] = vertices[end];
    assert.ok(Math.abs((b + ((d - b) * (x * 16 - a)) / (c - a)) / 16 - y) <= 0.25);
  }
  assert.equal(
    smooth(
      [
        [0, 0, 0, 0],
        [1, 0, 1024, 1],
        [2, 0, 0, 2],
      ],
      0,
    ).length,
    3,
  );
  assert.equal(
    smooth(
      path.map(([x, , p, t]) => [x, 5, p, t]),
      0.5,
    ).length,
    2,
  );
});
test('600 full-width, wavy pressure strokes fit replay storage', async () => {
  const ops = Array.from({ length: 600 }, (_, i) => {
    const raw = Array.from({ length: 257 }, (_, j) => [
      4 * j,
      20 + i * 1.62 + 8 * Math.sin(j / 20 + i),
      Math.round(750 + 220 * Math.sin(i + j / 16)),
      3 * j,
    ]);
    return { ...stroke, seed: Math.imul(i, 2654435761) >>> 0, points: smooth(raw, 0.5) };
  });
  const drawing = doc(...ops);
  const packed = await encodeDocument(drawing);
  const points = ops.reduce((n, s) => n + s.points.length, 0);
  console.log({ strokes: ops.length, points, json: JSON.stringify(drawing).length, gzip: packed.size });
  assert.ok(points < limits.points && packed.size < limits.gzip);
  assert.equal(packed.type, 'application/gzip');
  assert.deepEqual(await decodeDocument(packed), drawing);
});
test('validation rejects invalid shape, bounds, layer transitions and join', () => {
  const add = { op: 'layer-add', layer: 2, index: 1 };
  for (const invalid of [
    { ...doc(), reference: 'url' },
    { ...doc(), base: true },
    { ...doc(), version: 2 },
    doc({ ...stroke, join: true }),
    doc({ ...stroke, opacity: 256 }),
    doc({
      ...stroke,
      points: [
        [0, 1, 2, 10],
        [2, 2, 2, 1],
      ],
    }),
    doc({ ...stroke, points: [[16385, 1, 1, 1]] }),
    doc(add, { op: 'layer-remove', layer: 2 }, add),
    doc({ op: 'clear', layer: 2 }),
    doc({ op: 'layer-remove', layer: 1 }),
    doc({ op: 'fill', layer: 1, rgb: '#112233', runs: [[0, 2, 2]] }),
    doc({ op: 'layer-set', layer: 1, visible: 1 }),
    doc({ ...stroke, points: Array(150001).fill([0, 1, 2, 3]) }),
    doc(...Array(5001).fill({ op: 'clear', layer: null })),
  ])
    assert.throws(() => validateDocument(invalid));
});
test('gzip limits, truncation and malformed contents', async () => {
  const gzip = (s) => new Blob([gzipSync(s)]);
  for (const blob of [
    new Blob([new Uint8Array(limits.gzip + 1)]),
    gzip(' '.repeat(limits.bytes) + JSON.stringify(doc())),
    gzip('bad'),
    gzip(JSON.stringify(doc({ ...stroke, tool: 'unknown' }))),
    gzip('{}').slice(0, -4),
    gzip(new Uint8Array([255])),
  ])
    await assert.rejects(decodeDocument(blob));
});
test('scanline flood expands through one edge pixel without crossing the wall', () => {
  const data = new Uint8Array(4 * 1024 ** 2).fill(255);
  for (let y = 0; y < 1024; y++) {
    data.fill(210, (y * 1024 + 499) * 4, (y * 1024 + 500) * 4);
    data.fill(0, (y * 1024 + 500) * 4, (y * 1024 + 501) * 4);
  }
  const runs = flood(data, 0, 0, '#0055ff');
  assert.equal(runs.length, 1024);
  assert.ok(runs.every(([y, a, b], i) => i === y && a === 0 && b === 500));
  assert.deepEqual(flood(data, 0, 0, '#ffffff'), []);
});
test('compressed limit is independent of JSON and point limits', async () => {
  let seed = 125;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const points = Array.from({ length: 140000 }, (_, i) => [
    next() >>> 18,
    next() >>> 18,
    next() >>> 22,
    i >> 2,
  ]);
  const drawing = doc({ ...stroke, points });
  validateDocument(drawing);
  await assert.rejects(encodeDocument(drawing), /768 KiB/);
});
