/**
 * GFC outline cloud mark with optional sheared echo contour.
 */
import React from 'react';

const CLOUD = 'M18 36H46C52.6 36 57.5 31.1 57.5 25C57.5 19.3 53.2 14.8 47.6 14.3C46.2 14.2 44.8 14.4 43.6 14.9C40.9 8.9 34.8 5 27.9 5C18.7 5 11.4 12.1 11.4 21.1L11.5 22.1C8.4 23.3 6.5 26.2 6.5 29.4C6.5 33.2 9.7 36 14 36Z';

/** Renders the GFC outline cloud mark with an optional sheared secondary contour. */
export const GfcCloudMark: React.FC<{ size?: number; sheared?: boolean; strokeColor?: string }> = ({
  size = 44, sheared = false, strokeColor = '#38bdf8',
}) => (
  <svg width={size} height={Math.round((size * 42) / 64)} viewBox="0 0 64 42" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {sheared ? <path d={CLOUD} stroke="#38bdf8" strokeWidth={3.5} opacity={0.55} transform="translate(3.5 2.2)" /> : null}
    <path d={CLOUD} stroke={strokeColor} strokeWidth={3.8} />
  </svg>
);

/** Draws the GFC outline cloud mark onto a 2D Canvas context for PNG exports. */
export function drawGfcCloudMarkOnCanvas(
  ctx: CanvasRenderingContext2D, x: number, y: number, width: number, stroke: string, sheared?: boolean,
): void {
  const s = width / 64;
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const p = new Path2D(CLOUD);
  if (sheared) {
    ctx.save(); ctx.translate(3.5, 2.2); ctx.strokeStyle = '#38bdf8'; ctx.globalAlpha = 0.55; ctx.lineWidth = 3.5; ctx.stroke(p); ctx.restore();
  }
  ctx.strokeStyle = stroke; ctx.lineWidth = 3.8; ctx.stroke(p); ctx.restore();
}
