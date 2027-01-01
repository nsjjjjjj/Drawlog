export const tools = ['pen', 'pencil', 'marker', 'watercolor', 'eraser', 'highlighter'];
export function boundsOf({ points, width }) {
  // Restrict mask clearing and compositing to the touched pixels.
  let left = 1024,
    top = 1024,
    right = 0,
    bottom = 0;
  const pad = width / 2 + 1;
  for (const [x, y] of points) {
    left = Math.min(left, Math.floor(x / 16 - pad));
    top = Math.min(top, Math.floor(y / 16 - pad));
    right = Math.max(right, Math.ceil(x / 16 + pad));
    bottom = Math.max(bottom, Math.ceil(y / 16 + pad));
  }
  left = Math.max(0, left);
  top = Math.max(0, top);
  return [left, top, Math.min(1024, right) - left, Math.min(1024, bottom) - top];
}
export function drawStroke(ctx, stroke, clear) {
  const { points, rgb, width, tool } = stroke;
  const bounds = boundsOf(stroke);
  if (clear) ctx.clearRect(...bounds);
  ctx.fillStyle = ctx.strokeStyle = rgb;
  ctx.lineCap = ctx.lineJoin = 'round';
  if (tool === 'pencil' || tool === 'marker' || tool === 'watercolor') {
    textured(ctx, stroke, bounds);
    return bounds;
  }
  const [x, y, p] = points[0];
  if (
    points.length > 1 &&
    points.every((point) => point[2] === p) &&
    points.some((point) => point[0] !== x || point[1] !== y)
  ) {
    ctx.beginPath();
    ctx.lineWidth = width * (0.2 + (0.8 * p) / 1024);
    ctx.moveTo(x / 16, y / 16);
    for (const point of points) ctx.lineTo(point[0] / 16, point[1] / 16);
    ctx.stroke();
    return bounds;
  }
  let prev;
  for (const [qx, qy, p] of points) {
    const x = qx / 16,
      y = qy / 16,
      r = (width * (0.2 + (0.8 * p) / 1024)) / 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
    if (prev) {
      const angle = Math.atan2(y - prev.y, x - prev.x);
      const nx = Math.sin(angle),
        ny = -Math.cos(angle);
      ctx.beginPath();
      ctx.moveTo(prev.x + nx * prev.r, prev.y + ny * prev.r);
      ctx.lineTo(x + nx * r, y + ny * r);
      ctx.lineTo(x - nx * r, y - ny * r);
      ctx.lineTo(prev.x - nx * prev.r, prev.y - ny * prev.r);
      ctx.fill();
    }
    prev = { x, y, r };
  }
  return bounds;
}

// Carry unused distance across vertices. Neither input frequency nor frame
// count advances the generator.
function stampPath(points, spacing, stamp) {
  let remaining = spacing;
  let [x, y, p] = points[0];
  stamp(x / 16, y / 16, p / 1024);
  for (let i = 1; i < points.length; i++) {
    const [u, v, q] = points[i];
    const length = Math.hypot(u - x, v - y) / 16;
    for (; remaining <= length; remaining += spacing) {
      const t = remaining / length;
      stamp((x + t * (u - x)) / 16, (y + t * (v - y)) / 16, (p + t * (q - p)) / 1024);
    }
    remaining -= length;
    x = u;
    y = v;
    p = q;
  }
}
function textured(ctx, { points, tool, width, seed, rgb }, bounds) {
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  ctx.save();
  if (tool === 'pencil') {
    const spacing = Math.max(0.6, width * 0.075);
    stampPath(points, spacing, (x, y, p) => {
      const r = width * (0.26 + 0.22 * p);
      const count = Math.ceil(spacing * width * (0.12 + 0.72 * p));
      for (let i = 0; i < count; i++) {
        const theta = random() * 2 * Math.PI,
          rad = r * random() ** 0.72;
        const size = 0.5 + random() * 0.9;
        ctx.globalAlpha = (0.16 + 0.7 * p) * (0.4 + random() * 0.6);
        ctx.fillRect(
          x + Math.cos(theta) * rad - size / 2,
          y + Math.sin(theta) * rad - size / 2,
          size,
          size,
        );
      }
    });
  } else if (tool === 'marker') {
    ctx.rotate(-Math.PI / 5);
    const cos = Math.cos(Math.PI / 5),
      sin = Math.sin(Math.PI / 5);
    stampPath(points, Math.min(0.65, width * 0.25), (x, y, p) => {
      const w = width * (0.55 + 0.4 * p);
      ctx.fillRect(x * cos - y * sin - w / 2, x * sin + y * cos - w * 0.15, w, w * 0.3);
    });
  } else {
    watercolor(ctx, points, width, rgb, random, bounds);
  }
  ctx.restore();
}

// Record the strongest coverage at each pixel, then deposit extra pigment
// near the outside of the combined shape, never around individual stamps.
function watercolor(ctx, points, width, rgb, random, [left, top, w, h]) {
  const field = new Float32Array(w * h);
  const image = ctx.createImageData(w, h);
  const rgba = image.data;
  const color = parseInt(rgb.slice(1), 16);
  stampPath(points, Math.max(0.35, width * 0.08), (cx, cy, p) => {
    const r = Math.max(0.8, width * (0.3 + 0.15 * p + 0.03 * random()));
    const x = cx - left + (random() - 0.5) * width * 0.03;
    const y = cy - top + (random() - 0.5) * width * 0.03;
    const endX = Math.min(w, Math.ceil(x + r)),
      endY = Math.min(h, Math.ceil(y + r));
    for (let j = Math.max(0, Math.floor(y - r)); j < endY; j++) {
      const dy = (j + 0.5 - y) / r;
      for (let i = Math.max(0, Math.floor(x - r)); i < endX; i++) {
        const dx = (i + 0.5 - x) / r;
        const strength = 1 - dx * dx - dy * dy;
        const k = j * w + i;
        if (strength <= field[k]) continue;
        field[k] = strength;
        rgba[k * 4 + 3] = Math.round(100 + 80 * p);
      }
    }
  });
  for (let i = 0; i < field.length; i++) {
    const t = field[i];
    if (!t) continue;
    const k = i * 4;
    rgba[k] = color >> 16;
    rgba[k + 1] = (color >> 8) & 255;
    rgba[k + 2] = color & 255;
    const edge = 0.54 * Math.exp(-((t - 0.17) ** 2) / 0.018);
    rgba[k + 3] *= Math.min(1, t * 9) * (0.61 + edge + 0.15 * random());
  }
  ctx.putImageData(image, left, top);
}
