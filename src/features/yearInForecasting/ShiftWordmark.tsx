/**
 * Custom geometric SHIFT lettering sliced along a horizontal slip-fault.
 * Shared identically between DOM SVG and 2D Canvas Share Card rendering.
 */
import React from 'react';

export const SHIFT_UPPER_PATH =
  'M20 18H108V36H42V53H108V63H20ZM128 18H150V53H198V18H220V63H128ZM240 18H288V36H275V63H253V36H240ZM308 18H392V36H330V53H380V63H308ZM408 18H500V36H465V63H443V36H408Z';

export const SHIFT_LOWER_PATH =
  'M20 69H108V114H20V96H86V79H20ZM128 69H220V114H198V79H150V114H128ZM253 69H275V96H288V114H240V96H253ZM308 69H380V79H330V114H308ZM443 69H465V114H443Z';

/** Renders the custom geometric sliced SHIFT wordmark with registration crosshairs. */
export const ShiftWordmark: React.FC<{ label?: string }> = ({ label = 'SHIFT' }) => (
  <svg viewBox="0 0 520 132" role="img" aria-label={label} className="yif-sw">
    <g aria-hidden="true">
      <path d="M6 66H514" className="yif-sfl" />
      <path d="M10 10V22M4 16H16M510 110V122M504 116H516" className="yif-sx" />
    </g>
    <path d={SHIFT_UPPER_PATH} className="yif-su" />
    <path d={SHIFT_LOWER_PATH} className="yif-sl" />
  </svg>
);

/** Draws the custom sliced SHIFT wordmark onto a 2D Canvas context for Share Card PNGs. */
export function drawShiftWordmarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  bounds: [number, number, number],
  colors: [string, string, string?],
): void {
  const [posX, posY, width] = bounds;
  const [upperFill, lowerFill, faultStroke] = colors;
  const scaleFactor = width / 520;

  ctx.save();
  ctx.translate(posX, posY);
  ctx.scale(scaleFactor, scaleFactor);

  if (faultStroke) {
    ctx.save();
    ctx.strokeStyle = faultStroke;
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(6, 66);
    ctx.lineTo(514, 66);
    ctx.stroke();
    ctx.restore();
  }

  for (const [offsetX, fill, pathData] of [
    [8, upperFill, SHIFT_UPPER_PATH],
    [-8, lowerFill, SHIFT_LOWER_PATH],
  ] as const) {
    ctx.save();
    ctx.translate(offsetX, 0);
    ctx.fillStyle = fill;
    ctx.fill(new Path2D(pathData));
    ctx.restore();
  }

  ctx.restore();
}
