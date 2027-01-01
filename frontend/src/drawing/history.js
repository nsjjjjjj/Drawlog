import { layer, copy, paint } from './render.js';
import { tools } from './brushes.js';
export const header = { format: 'drawlog-commands', version: 1, renderer: 1, side: 1024, base: false };
const integer = (n, max, min = 0) => Number.isInteger(n) && n >= min && n <= max;
function requireValid(ok) {
  if (!ok) throw new TypeError('Invalid drawing command');
}
export function validateStroke(s) {
  requireValid(
    tools.includes(s.tool) &&
      /^#[\da-f]{6}$/i.test(s.rgb) &&
      Number.isFinite(s.width) &&
      s.width >= 1 &&
      s.width <= 128 &&
      integer(s.opacity, 255) &&
      integer(s.seed, 4294967295),
  );
  requireValid(
    Array.isArray(s.points) &&
      s.points.length &&
      s.points.every(
        (p) =>
          Array.isArray(p) &&
          p.length === 4 &&
          [16384, 16384, 1024, 65535].every((max, i) => integer(p[i], max)),
      ),
  );
}
export function history(mask, base) {
  let layers = [layer(1, base)],
    next = 2,
    cursor = 0,
    cache = [];
  // Split paths from one pointer share a session-local undo boundary.
  const continuation = [];
  const ops = [],
    sizes = [JSON.stringify({ ...header, ops: [] }).length],
    counts = [0];
  function apply(s) {
    const i = layers.findIndex((l) => l.id === s.layer),
      l = layers[i];
    if (s.op === 'layer-add') {
      requireValid(
        layers.length < 3 &&
          integer(s.index, layers.length) &&
          integer(s.layer, Number.MAX_SAFE_INTEGER, next),
      );
      next = s.layer + 1;
      layers.splice(s.index, 0, layer(s.layer));
      return;
    }
    if (s.op === 'clear' && s.layer === null) {
      for (const a of layers) a.ctx.clearRect(0, 0, 1024, 1024);
      return;
    }
    requireValid(l);
    switch (s.op) {
      case 'stroke':
        validateStroke(s);
        paint(l.ctx, s, mask);
        break;
      case 'clear':
        l.ctx.clearRect(0, 0, 1024, 1024);
        break;
      case 'layer-remove':
        requireValid(layers.length > 1);
        layers.splice(i, 1);
        break;
      case 'layer-move':
        requireValid(integer(s.index, layers.length - 1));
        layers.splice(i, 1);
        layers.splice(s.index, 0, l);
        break;
      case 'layer-set':
        requireValid(
          ('visible' in s || 'opacity' in s) &&
            (!('visible' in s) || typeof s.visible === 'boolean') &&
            (!('opacity' in s) || integer(s.opacity, 255)),
        );
        if ('visible' in s) l.visible = s.visible;
        if ('opacity' in s) l.opacity = s.opacity;
        break;
      default:
        throw new Error('Unsupported drawing command');
    }
  }
  function push(s, joined = false) {
    const bytes = new TextEncoder().encode(JSON.stringify(s)).length;
    apply(s);
    cache = cache.filter((c) => c.at <= cursor);
    ops.length = cursor;
    continuation.length = cursor;
    continuation.push(joined);
    ops.push(s);
    sizes[cursor + 1] = sizes[cursor] + bytes + Number(cursor > 0);
    counts[cursor + 1] = counts[cursor] + (s.points?.length ?? 0);
    cursor++;
    if (cursor % 20 === 0) {
      cache.push({ at: cursor, layers: copy(layers), next });
      if (cache.length > 3) cache.shift();
    }
  }
  function seek(target) {
    if (target < 0 || target > ops.length) return;
    const c = cache.findLast((c) => c.at <= target);
    const high = next;
    layers = c ? copy(c.layers) : [layer(1, base)];
    next = c?.next ?? 2;
    for (let i = c?.at ?? 0; i < target; i++) apply(ops[i]);
    next = Math.max(high, next);
    cursor = target;
  }
  return {
    push,
    step(delta) {
      let target = cursor + delta;
      while (continuation[target]) target += delta;
      seek(target);
    },
    get cursor() {
      return cursor;
    },
    get next() {
      return next;
    },
    get layers() {
      return layers;
    },
    get canRedo() {
      return cursor < ops.length;
    },
    get exportable() {
      return !base && cursor <= 1500 && counts[cursor] <= 30000 && sizes[cursor] <= 768 * 1024;
    },
    document: () => ({ ...header, base: !!base, ops: structuredClone(ops.slice(0, cursor)) }),
  };
}
