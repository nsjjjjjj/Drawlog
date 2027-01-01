import test from 'node:test';
import assert from 'node:assert/strict';
import { clip, collect, smooth } from './input.js';
import { view, inverse, pair, pinch } from './viewport.js';
import { validateStroke } from './history.js';
test('fractional layout and moving pinch anchor', () => {
  const w = 504.125,
    h = 403.25,
    v = view(w, h);
  const a = pair([
      [160, 180],
      [320, 180],
    ]),
    b = pair([
      [100, 200],
      [420, 200],
    ]);
  const after = pinch(w, h, a, v, b);
  assert.equal(after.z, 2);
  assert.deepEqual(inverse(after, b.mid), inverse(v, a.mid));
  assert.equal(pinch(w, h, a, v, { mid: b.mid, distance: 1000 }).z, 4);
});
test('clipping, disjoint re-entry and endpoint quantization', () => {
  assert.deepEqual(clip([-10, 0], [1034, 0]), [
    [0, 0],
    [1024, 0],
  ]);
  assert.equal(clip([0, -2], [10, -1]), null);
  const stroke = { start: 0, parts: [] };
  for (const x of [10, 1040, 90]) collect(stroke, { x, timeStamp: 80000 }, (e) => [e.x, 2]);
  assert.equal(stroke.parts.length, 2);
  assert.deepEqual(smooth(stroke.parts[1], 0.5).at(-1), [1440, 32, 1024, 65535]);
});
test('coalesced samples sorted and deduplicated, pressure retained on release', () => {
  const stroke = { start: 0, pressure: true, parts: [] };
  const event = { timeStamp: 3, pressure: 0 };
  collect(
    stroke,
    {
      ...event,
      getCoalescedEvents: () => [
        { timeStamp: 2, pressure: 0.75 },
        { timeStamp: 1, pressure: 0.25 },
        event,
      ],
    },
    (e) => [e.timeStamp, 1],
  );
  assert.deepEqual(stroke.parts[0], [
    [1, 1, 256, 1],
    [2, 1, 768, 2],
    [3, 1, 768, 3],
  ]);
});
test('brush bounds', () => {
  const stroke = {
    tool: 'pen',
    width: 128,
    seed: 4294967295,
    opacity: 255,
    rgb: '#ff0000',
    points: [[16384, 0, 1024, 65535]],
  };
  validateStroke(stroke);
  for (const patch of [{ width: 129 }, { tool: 'fill' }, { opacity: 256 }, { points: [[1, -1, 1, 1]] }])
    assert.throws(() => validateStroke({ ...stroke, ...patch }));
});
