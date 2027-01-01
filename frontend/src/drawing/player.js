import { validateDocument } from './document.js';
import { board, compose } from './render.js';
import { history } from './history.js';

function partial(op, fraction) {
  const points = op.points;
  const position = fraction * (points.length - 1),
    i = Math.floor(position);
  const prefix = points.slice(0, i + 1);
  if (i + 1 < points.length)
    prefix.push(points[i].map((n, k) => Math.round(n + (points[i + 1][k] - n) * (position - i))));
  return { ...op, points: prefix };
}
// maxDuration is in seconds. Progress is measured in active foreground time.
export function createPlayer({ canvas, document: doc, maxDuration = 20, onProgress = () => {} }) {
  const ops = structuredClone(validateDocument(doc).ops);
  if (!Number.isFinite(maxDuration) || maxDuration <= 0) throw new RangeError('Invalid duration');
  const duration = Math.min(maxDuration * 1000, Math.max(300, ops.length * 240));
  const mask = board(),
    scratch = board();
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let h = history(mask, null, true),
    position = 0,
    origin,
    frame,
    playing = false,
    dead = false;
  const page = canvas.ownerDocument;
  function render(p) {
    position = p;
    const offset = p * ops.length,
      n = Math.floor(offset);
    if (n < h.cursor) h = history(mask, null, true);
    while (h.cursor < n) h.push(ops[h.cursor]);
    const preview = offset > n && ops[n]?.op === 'stroke' ? [partial(ops[n], offset - n)] : null;
    compose(ctx, h.layers, preview, mask, scratch);
    if (p === 1) playing = false;
    onProgress(p);
  }
  function tick() {
    if (dead || !playing || page.hidden) return;
    render(Math.min(1, (performance.now() - origin) / duration));
    if (playing) frame = requestAnimationFrame(tick);
  }
  function resume() {
    cancelAnimationFrame(frame);
    if (playing && !page.hidden) {
      origin = performance.now() - position * duration;
      frame = requestAnimationFrame(tick);
    }
  }
  function pause() {
    playing = false;
    cancelAnimationFrame(frame);
  }
  page.addEventListener('visibilitychange', resume);
  render(0);
  return {
    play() {
      if (dead || playing) return;
      if (position === 1) render(0);
      playing = true;
      resume();
    },
    pause,
    seek(p) {
      if (dead) return;
      if (!Number.isFinite(p) || p < 0 || p > 1) throw new RangeError('Invalid progress');
      render(p);
      resume();
    },
    destroy() {
      pause();
      dead = true;
      page.removeEventListener('visibilitychange', resume);
      h = null;
    },
  };
}
