/** Canvas drawing for the custom sliced SHIFT wordmark on the share card. */
import { YIF_COLORS } from './brand';
import {
  SHIFT_BOTTOM_OFFSET,
  SHIFT_FAULT_END_X,
  SHIFT_FAULT_START_X,
  SHIFT_GHOST_X,
  SHIFT_LETTERS,
  SHIFT_SEAM_Y,
  SHIFT_TOP_OFFSET,
  SHIFT_VIEWBOX,
} from './shiftLettering';
import type { Ctx } from './shareCardPaint';

interface PaintLettersOptions {
  ctx: Ctx;
  color: string;
  offsetX: number;
  offsetY: number;
}

interface WordmarkSpec {
  ctx: Ctx;
  x: number;
  y: number;
  width: number;
}

export interface WordmarkBox {
  height: number;
  bottom: number;
}

/** Fills every SHIFT letter translated to one plate position. */
const paintWordPlate = ({ ctx, color, offsetX, offsetY }: PaintLettersOptions): void => {
  ctx.save();
  ctx.fillStyle = color;
  ctx.translate(offsetX, offsetY);
  SHIFT_LETTERS.forEach((letter) => {
    ctx.save();
    ctx.translate(letter.x, 0);
    ctx.fill(new Path2D(letter.path));
    ctx.restore();
  });
  ctx.restore();
};

/** Top or bottom half of the word, clipped at the fault seam. */
const paintWordHalf = ({ ctx, half }: { ctx: Ctx; half: 'top' | 'bottom' }): void => {
  ctx.save();
  ctx.beginPath();
  if (half === 'top') {
    ctx.rect(-90, -90, 760, SHIFT_SEAM_Y + 90);
    ctx.clip();
    paintWordPlate({
      ctx,
      color: YIF_COLORS.lime,
      offsetX: SHIFT_TOP_OFFSET.x + SHIFT_GHOST_X,
      offsetY: SHIFT_TOP_OFFSET.y,
    });
    paintWordPlate({ ctx, color: YIF_COLORS.ink, offsetX: SHIFT_TOP_OFFSET.x, offsetY: SHIFT_TOP_OFFSET.y });
  } else {
    ctx.rect(-90, SHIFT_SEAM_Y, 760, 260);
    ctx.clip();
    paintWordPlate({
      ctx,
      color: YIF_COLORS.magenta,
      offsetX: SHIFT_BOTTOM_OFFSET.x - SHIFT_GHOST_X,
      offsetY: SHIFT_BOTTOM_OFFSET.y,
    });
    paintWordPlate({ ctx, color: YIF_COLORS.ink, offsetX: SHIFT_BOTTOM_OFFSET.x, offsetY: SHIFT_BOTTOM_OFFSET.y });
  }
  ctx.restore();
};

/** Fault line, end arrows, and interior ticks across the slice gap. */
const paintFaultRule = ({ ctx }: { ctx: Ctx }): void => {
  const seam = SHIFT_SEAM_Y;
  ctx.save();
  ctx.strokeStyle = YIF_COLORS.magenta;
  ctx.lineWidth = 3;
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(SHIFT_FAULT_START_X, seam);
  ctx.lineTo(SHIFT_FAULT_END_X, seam);
  ctx.moveTo(SHIFT_FAULT_START_X + 14, seam - 8);
  ctx.lineTo(SHIFT_FAULT_START_X, seam);
  ctx.lineTo(SHIFT_FAULT_START_X + 14, seam + 8);
  ctx.moveTo(SHIFT_FAULT_END_X - 14, seam - 8);
  ctx.lineTo(SHIFT_FAULT_END_X, seam);
  ctx.lineTo(SHIFT_FAULT_END_X - 14, seam + 8);
  [0, 98, 196, 294, 396].forEach((tick) => {
    ctx.moveTo(tick, seam - 4);
    ctx.lineTo(tick, seam + 4);
  });
  ctx.stroke();
  ctx.restore();
};

/** Draws the sliced, misregistered SHIFT wordmark and returns its drawn height. */
export const drawShiftWordmark = ({ ctx, x, y, width }: WordmarkSpec): WordmarkBox => {
  const scale = width / SHIFT_VIEWBOX.width;
  const height = SHIFT_VIEWBOX.height * scale;
  ctx.save();
  ctx.translate(x - SHIFT_VIEWBOX.x * scale, y - SHIFT_VIEWBOX.y * scale);
  ctx.scale(scale, scale);
  paintWordHalf({ ctx, half: 'top' });
  paintWordHalf({ ctx, half: 'bottom' });
  paintFaultRule({ ctx });
  ctx.restore();
  return { height, bottom: y + height };
};
