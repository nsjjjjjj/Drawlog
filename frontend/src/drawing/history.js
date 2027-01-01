import { layer, copy, paint } from './render.js';
import { boundsOf } from './brushes.js';
import { paintRuns } from './fill.js';
import { header, integer, requireValid, validateStroke, limits } from './document.js';
export { header, validateStroke };
export function history(mask, base, playback = false) {
  let layers = [layer(1, base)],
    next = 2,
    cursor = 0,
    cache = [];
  // Keep small before-images for recent strokes. Large edits and layer
  // changes fall back to replay from the nearest checkpoint.
  let patches = [],
    pixels = 0;
  function remember(s) {
    const [x, y, w, h] = boundsOf(s);
    if (w * h > 262144) return;
    const ctx = layers.find((l) => l.id === s.layer).ctx;
    const tile = document.createElement('canvas');
    tile.width = w;
    tile.height = h;
    tile.getContext('2d', { willReadFrequently: true }).drawImage(ctx.canvas, x, y, w, h, 0, 0, w, h);
    pixels += w * h;
    patches.push({ at: cursor, x, y, tile, area: w * h });
    while (pixels > 2097152 || patches.length > 64) pixels -= patches.shift().area;
  }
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
      case 'fill':
        paintRuns(l.ctx, s);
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
  function push(s) {
    if (playback) {
      apply(s);
      cursor++;
      return;
    }
    while (patches.at(-1)?.at >= cursor) pixels -= patches.pop().area;
    if (s.op === 'stroke') remember(s);
    const bytes = new TextEncoder().encode(JSON.stringify(s)).length;
    apply(s);
    cache = cache.filter((c) => c.at <= cursor);
    ops.length = cursor;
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
    if (target === cursor - 1) {
      const patch = patches.find((p) => p.at === target);
      if (patch) {
        const { tile, x, y } = patch;
        const ctx = layers.find((l) => l.id === ops[target].layer).ctx;
        ctx.clearRect(x, y, tile.width, tile.height);
        ctx.drawImage(tile, x, y);
        cursor = target;
        return;
      }
    }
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
      while (ops[target]?.join) target += delta;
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
    get bytes() {
      return sizes[cursor];
    },
    get exportable() {
      return (
        !base && cursor <= limits.ops && counts[cursor] <= limits.points && sizes[cursor] <= limits.bytes
      );
    },
    document: () => ({ ...header, base: !!base, ops: structuredClone(ops.slice(0, cursor)) }),
  };
}
