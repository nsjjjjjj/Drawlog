export const tools = ['pen', 'eraser', 'highlighter'];
export function maskStroke(ctx, { points, rgb, width }) {
  ctx.clearRect(0, 0, 1024, 1024);
  ctx.fillStyle = ctx.strokeStyle = rgb;
  ctx.lineCap = ctx.lineJoin = 'round';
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
}
