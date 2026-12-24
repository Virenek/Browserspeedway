/** Proste znaki zmyślonych firm: na bandzie i na motocyklach. */
export type Mark = 'disc' | 'ring' | 'bars' | 'wedge' | 'none';

export function drawMark(ctx: CanvasRenderingContext2D, mark: Mark, cx: number, cy: number, r: number, color: string) {
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.lineWidth = r * 0.42;
  ctx.beginPath();
  if (mark === 'disc') ctx.arc(cx, cy, r, 0, Math.PI * 2);
  if (mark === 'wedge') {
    ctx.moveTo(cx - r, cy + r * 0.85);
    ctx.lineTo(cx + r * 0.15, cy - r);
    ctx.lineTo(cx + r, cy + r * 0.85);
  }
  ctx.fill();
  if (mark === 'ring') {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.8, 0.5, Math.PI * 1.75);
    ctx.stroke();
  }
  if (mark === 'bars') for (let k = 0; k < 3; k++) ctx.fillRect(cx - r + k * r * 0.7, cy - r + k * r * 0.35, r * 0.42, r * 2 - k * r * 0.35);
}
