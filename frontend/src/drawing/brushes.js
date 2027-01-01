export const tools = ['pen', 'eraser', 'highlighter'];
export function drawStroke(ctx, { points, rgb, width }, clear) {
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
  const bounds = [left, top, right - left, bottom - top];
  if (clear) ctx.clearRect(...bounds);
  ctx.fillStyle = ctx.strokeStyle = rgb;
  ctx.lineCap = ctx.lineJoin = 'round';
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
