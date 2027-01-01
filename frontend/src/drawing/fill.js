const side = 1024;
export const fullRuns = () => Array.from({ length: side }, (_, row) => [row, 0, side]);
// Four-connected scanline flood. Expand only after traversal, so edge coverage
// never creates a path through a thin wall.
export function flood(data, x, y, rgb, tolerance = 24) {
  const start = y * side + x;
  const [r, g, b] = data.subarray(start * 4, start * 4 + 3);
  if (parseInt(rgb.slice(1), 16) === ((r << 16) | (g << 8) | b)) return [];
  // The first background fill is common. Compare packed pixels before
  // allocating the connectivity map or traversing adjacent scanlines.
  const packed = new Uint32Array(data.buffer, data.byteOffset, side * side);
  let i = 1;
  while (i < packed.length && packed[i] === packed[0]) i++;
  if (i === packed.length) return fullRuns();
  const seen = new Uint8Array(side * side);
  const matches = (i) =>
    !seen[i] &&
    Math.abs(data[i * 4] - r) <= tolerance &&
    Math.abs(data[i * 4 + 1] - g) <= tolerance &&
    Math.abs(data[i * 4 + 2] - b) <= tolerance;
  const stack = [start],
    rows = [];
  while (stack.length) {
    const at = stack.pop();
    if (seen[at]) continue;
    const row = at >> 10,
      offset = row * side;
    let left = at,
      right = at + 1;
    while (left > offset && matches(left - 1)) left--;
    while (right < offset + side && matches(right)) right++;
    seen.fill(1, left, right);
    for (const step of [-side, side]) {
      if (left + step < 0 || right + step > seen.length) continue;
      let inside = false;
      for (let i = left + step; i < right + step; i++) {
        const ok = matches(i);
        if (ok && !inside) stack.push(i);
        inside = ok;
      }
    }
    for (let j = Math.max(0, row - 1); j <= Math.min(side - 1, row + 1); j++) {
      (rows[j] ??= []).push([Math.max(0, left - offset - 1), Math.min(side, right - offset + 1)]);
    }
  }
  const runs = [];
  rows.forEach((intervals, row) => {
    intervals.sort((a, b) => a[0] - b[0]);
    for (const [left, right] of intervals) {
      const last = runs.at(-1);
      if (last?.[0] === row && last[2] >= left) last[2] = Math.max(last[2], right);
      else runs.push([row, left, right]);
    }
  });
  return runs;
}
export function paintRuns(ctx, { rgb, runs }) {
  ctx.fillStyle = rgb;
  for (let i = 0; i < runs.length;) {
    const [y, x, end] = runs[i++];
    let height = 1;
    while (i < runs.length && runs[i][0] === y + height && runs[i][1] === x && runs[i][2] === end) {
      i++;
      height++;
    }
    ctx.fillRect(x, y, end - x, height);
  }
}
