export const clamp = (v, max = 1) => Math.max(0, Math.min(max, v));
export function view(w, h, z = 1, x = 0, y = 0) {
  const size = Math.min(w, h) * z,
    limit = (size - Math.min(w, h)) / 2;
  const bound = (n) => Math.max(-limit, Math.min(n, limit));
  return { z, s: size / 1024, x: w / 2 - size / 2 + bound(x), y: h / 2 - size / 2 + bound(y) };
}
export const inverse = (v, [x, y]) => [(x - v.x) / v.s, (y - v.y) / v.s];
export function pair([a, b]) {
  return { mid: a.map((n, i) => (n + b[i]) / 2), distance: Math.hypot(a[0] - b[0], a[1] - b[1]) };
}
export function pinch(w, h, start, v, current) {
  const z = Math.max(1, clamp((v.z * current.distance) / Math.max(1, start.distance), 4));
  const [x, y] = inverse(v, start.mid);
  const s = (Math.min(w, h) * z) / 1024;
  return view(w, h, z, current.mid[0] - w / 2 + s * (512 - x), current.mid[1] - h / 2 + s * (512 - y));
}
