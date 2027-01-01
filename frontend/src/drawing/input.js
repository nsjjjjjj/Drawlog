import { clamp } from './viewport.js';
const mix = (a, b, t = 0.5) => a.map((v, i) => v + (b[i] - v) * t);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
// Intersect the parameter interval of a segment with both document axes.
export function clip(a, b) {
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 2; i++) {
    const d = b[i] - a[i];
    if (!d) {
      if (a[i] < 0 || a[i] > 1024) return null;
      continue;
    }
    const u = -a[i] / d,
      v = (1024 - a[i]) / d;
    lo = Math.max(lo, Math.min(u, v));
    hi = Math.min(hi, Math.max(u, v));
  }
  return lo <= hi ? [mix(a, b, lo), mix(a, b, hi)] : null;
}
// Iterative Douglas-Peucker. Reserve 0.05 px for rounding and retain pressure extrema.
export function simplify(path) {
  const keep = new Set([0, path.length - 1]);
  const stack = [[0, path.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop();
    const a = path[lo],
      b = path[hi],
      dx = b[0] - a[0],
      dy = b[1] - a[1];
    const len = dx * dx + dy * dy;
    let worst = 1,
      split;
    for (let i = lo + 1; i < hi; i++) {
      const p = path[i],
        x = p[0] - a[0],
        y = p[1] - a[1];
      const t = len ? clamp((x * dx + y * dy) / len) : (i - lo) / (hi - lo);
      const error = Math.max(
        ((x - t * dx) ** 2 + (y - t * dy) ** 2) / 0.04,
        Math.abs(p[2] - a[2] - t * (b[2] - a[2])) / 4,
      );
      if (error > worst) {
        worst = error;
        split = i;
      }
    }
    if (split !== undefined) {
      keep.add(split);
      stack.push([lo, split], [split, hi]);
    }
  }
  const points = [];
  path.forEach((p, i) => {
    if (!keep.has(i)) return;
    const q = p.map((n, j) => Math.round(j < 2 ? n * 16 : n));
    if (!points.length || q.some((n, j) => j < 3 && points.at(-1)[j] !== n)) points.push(q);
  });
  return points;
}
export function smooth(raw, amount) {
  if (!amount || raw.length < 3) return simplify(raw);
  let prev = raw[0];
  const path = [prev];
  let control = prev;
  for (let i = 1; i < raw.length - 1; i++) {
    const a = raw[i - 1],
      b = raw[i],
      c = raw[i + 1];
    const cosine =
      ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) /
      (distance(a, b) * distance(b, c) || 1);
    const k = amount * clamp(cosine);
    control = mix(b, control, k * Math.exp(-distance(control, b) / 8));
    const start = prev,
      end = mix(control, c, k / 2);
    for (let j = 1; j <= 4; j++) {
      const t = j / 4;
      path.push(mix(mix(start, control, t), mix(control, end, t), t));
    }
    prev = end;
  }
  path.push(raw.at(-1));
  return simplify(path);
}
export function samples(e) {
  const events = e.getCoalescedEvents?.() ?? [];
  return [...events, e].sort((a, b) => a.timeStamp - b.timeStamp);
}
export function collect(stroke, event, xy) {
  for (const e of samples(event)) {
    const p = stroke.pressure && e.pressure ? clamp(e.pressure) * 1024 : (stroke.last?.[2] ?? 1024);
    const b = [...xy(e), p, clamp(e.timeStamp - stroke.start, 65535)];
    const a = stroke.last ?? b;
    if (stroke.last && b.slice(0, 3).every((n, i) => n === a[i])) continue;
    stroke.last = b;
    const segment = clip(a, b);
    if (!segment) continue;
    if (!stroke.parts.length || a.slice(0, 2).some((x) => x < 0 || x > 1024))
      stroke.parts.push([segment[0]]);
    if (distance(...segment) || a[2] !== b[2]) stroke.parts.at(-1).push(segment[1]);
  }
}
