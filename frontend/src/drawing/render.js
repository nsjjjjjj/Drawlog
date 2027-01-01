import { drawStroke } from './brushes.js';
export function board(source) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (source) ctx.drawImage(source, 0, 0, 1024, 1024);
  return ctx;
}
export const layer = (id, source) => ({ id, visible: true, opacity: 255, ctx: board(source) });
export const copy = (layers) => layers.map((l) => ({ ...l, ctx: board(l.ctx.canvas) }));
export function paint(ctx, stroke, mask) {
  if (stroke.tool === 'pen' && stroke.opacity === 255) {
    drawStroke(ctx, stroke, false);
    return;
  }
  const bounds = drawStroke(mask, stroke, true);
  ctx.save();
  ctx.globalAlpha = stroke.opacity / 255;
  if (stroke.tool === 'eraser') ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(mask.canvas, ...bounds, ...bounds);
  ctx.restore();
}
export function compose(ctx, layers, preview, mask, scratch, reference) {
  ctx.save();
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, 1024, 1024);
  if (reference) {
    const { image, x, y, scale, opacity } = reference;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 1024, 1024);
    ctx.clip();
    ctx.globalAlpha = opacity;
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.drawImage(image, 0, 0);
    ctx.restore();
  }
  for (const l of layers) {
    if (!l.visible) continue;
    let source = l.ctx.canvas;
    if (preview?.[0]?.layer === l.id) {
      scratch.clearRect(0, 0, 1024, 1024);
      scratch.drawImage(source, 0, 0);
      for (const part of preview) paint(scratch, part, mask);
      source = scratch.canvas;
    }
    ctx.globalAlpha = l.opacity / 255;
    ctx.drawImage(source, 0, 0);
  }
  ctx.restore();
}
