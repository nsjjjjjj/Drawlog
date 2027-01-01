import { tools } from './brushes.js';
export const header = Object.freeze({
  format: 'drawlog-commands',
  version: 1,
  renderer: 1,
  side: 1024,
  base: false,
});
export const limits = Object.freeze({
  bytes: 4 * 1024 * 1024,
  gzip: 768 * 1024,
  ops: 5000,
  points: 150000,
});
export const integer = (n, max, min = 0) => Number.isInteger(n) && n >= min && n <= max;
export function requireValid(ok) {
  if (!ok) throw new TypeError('Invalid drawing command');
}
export const color = (rgb) => typeof rgb === 'string' && /^#[\da-f]{6}$/i.test(rgb);
function fields(obj, keys) {
  requireValid(
    obj &&
      typeof obj === 'object' &&
      !Array.isArray(obj) &&
      Object.keys(obj).every((k) => keys.includes(k)),
  );
}
export function validateStroke(s) {
  requireValid(
    tools.includes(s.tool) &&
      color(s.rgb) &&
      Number.isFinite(s.width) &&
      s.width >= 1 &&
      s.width <= 128 &&
      integer(s.opacity, 255) &&
      integer(s.seed, 4294967295),
  );
  requireValid(Array.isArray(s.points) && s.points.length);
  let time = 0;
  for (const p of s.points) {
    requireValid(
      Array.isArray(p) &&
        p.length === 4 &&
        integer(p[0], 16384) &&
        integer(p[1], 16384) &&
        integer(p[2], 1024) &&
        integer(p[3], 65535, time),
    );
    time = p[3];
  }
}
export function validateDocument(doc, { local = false } = {}) {
  fields(doc, [...Object.keys(header), 'ops']);
  requireValid(
    Object.keys(header).every((k) =>
      k === 'base' && local ? typeof doc.base === 'boolean' : doc[k] === header[k],
    ),
  );
  requireValid(Array.isArray(doc.ops) && (local || doc.ops.length <= limits.ops));
  const layers = new Set([1]);
  let last = 1,
    previous,
    count = 0;
  for (const s of doc.ops) {
    const only = (...keys) => fields(s, ['op', 'layer', ...keys]);
    if (s.op === 'layer-add') {
      only('index');
      requireValid(
        integer(s.layer, Number.MAX_SAFE_INTEGER, last + 1) &&
          layers.size < 3 &&
          integer(s.index, layers.size),
      );
      layers.add(s.layer);
      last = s.layer;
    } else {
      requireValid(layers.has(s.layer) || (s.op === 'clear' && s.layer === null));
      switch (s.op) {
        case 'stroke':
          only('tool', 'rgb', 'width', 'opacity', 'seed', 'points', 'join');
          validateStroke(s);
          requireValid(
            !('join' in s) ||
              (s.join === true &&
                previous?.op === 'stroke' &&
                previous.layer === s.layer &&
                previous.tool === s.tool),
          );
          count += s.points.length;
          requireValid(local || count <= limits.points);
          break;
        case 'fill':
          only('rgb', 'runs');
          requireValid(color(s.rgb) && Array.isArray(s.runs) && s.runs.length);
          for (const r of s.runs)
            requireValid(
              Array.isArray(r) &&
                r.length === 3 &&
                integer(r[0], 1023) &&
                integer(r[1], 1023) &&
                integer(r[2], 1024, r[1] + 1),
            );
          break;
        case 'layer-remove':
          only();
          requireValid(layers.size > 1);
          layers.delete(s.layer);
          break;
        case 'layer-move':
          only('index');
          requireValid(integer(s.index, layers.size - 1));
          break;
        case 'layer-set':
          only('visible', 'opacity');
          requireValid(
            ('visible' in s || 'opacity' in s) &&
              (!('visible' in s) || typeof s.visible === 'boolean') &&
              (!('opacity' in s) || integer(s.opacity, 255)),
          );
          break;
        case 'clear':
          only();
          break;
        default:
          requireValid(false);
      }
    }
    previous = s;
  }
  // All legal field names and values are ASCII.
  if (!local) requireValid(JSON.stringify(doc).length <= limits.bytes);
  return doc;
}
export async function encodeDocument(doc) {
  const stream = new Blob([JSON.stringify(validateDocument(doc))])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  const blob = await new Response(stream).blob();
  if (blob.size > limits.gzip) throw new RangeError('Compressed drawing exceeds 768 KiB');
  return blob.slice(0, blob.size, 'application/gzip');
}
export async function decodeDocument(blob) {
  if (!(blob instanceof Blob) || blob.size > limits.gzip)
    throw new RangeError('Invalid compressed drawing size');
  const reader = blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0,
    json = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > limits.bytes) throw new RangeError('Drawing exceeds 4 MiB');
      json += decoder.decode(value, { stream: true });
    }
    return validateDocument(JSON.parse(json + decoder.decode()));
  } finally {
    await reader.cancel();
  }
}
