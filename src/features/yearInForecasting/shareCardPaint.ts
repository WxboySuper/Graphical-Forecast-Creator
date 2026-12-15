/** Low-level canvas drawing helpers shared by every part of the share card. */
import {
  CLOUD_MARK_PATH,
  CLOUD_MARK_STROKE_WIDTH,
  CLOUD_MARK_VIEWBOX,
  YIF_COLORS,
} from './brand';

export type Ctx = CanvasRenderingContext2D;

const DISPLAY = '"Bricolage Grotesque", system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO = '"IBM Plex Mono", ui-monospace, Consolas, monospace';

export interface TextOptions {
  size: number;
  weight?: number;
  family?: 'display' | 'mono';
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  tracking?: number;
}

export interface TextSpec extends TextOptions {
  text: string;
  x: number;
  y: number;
}

export interface ParagraphSpec extends TextOptions {
  text: string;
  x: number;
  y: number;
  maxWidth: number;
  lineHeight: number;
  align?: CanvasTextAlign;
}

export interface FittedTitle {
  size: number;
  lines: string[];
}

export interface RoundRectSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
}

export interface BackgroundSpec {
  width: number;
  height: number;
}

export interface BrandMarkSpec {
  ctx: Ctx;
  left: number;
  top: number;
  size: number;
  fill: string;
  iconColor: string;
}

/** Side margin for the card at story or post size. */
export const cardMargin = ({ compact }: { compact: boolean }): number => (compact ? 46 : 68);

/** Sets font, fill, alignment, baseline, and tracking on the context. */
export const applyText = (ctx: Ctx, options: TextOptions): void => {
  const family = options.family === 'mono' ? MONO : DISPLAY;
  ctx.font = `${options.weight ?? 500} ${options.size}px ${family}`;
  ctx.fillStyle = options.color ?? YIF_COLORS.ink;
  ctx.textAlign = options.align ?? 'left';
  ctx.textBaseline = options.baseline ?? 'alphabetic';
  ctx.letterSpacing = `${options.tracking ?? 0}px`;
};

/** Applies a text style and draws one line. */
export const drawText = (ctx: Ctx, spec: TextSpec): void => {
  applyText(ctx, spec);
  ctx.fillText(spec.text, spec.x, spec.y);
};

/** Measures a styled string without drawing it. */
export const measureText = (ctx: Ctx, spec: TextSpec): number => {
  applyText(ctx, spec);
  return ctx.measureText(spec.text).width;
};

/** Wraps text into lines that fit the given width. */
export const wrapLines = (ctx: Ctx, spec: TextOptions & { text: string; maxWidth: number }): string[] => {
  applyText(ctx, spec);
  const words = spec.text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  words.forEach((word) => {
    const candidate = current ? `${current} ${word}` : word;
    if (current === '' || ctx.measureText(candidate).width <= spec.maxWidth) {
      current = candidate;
      return;
    }
    lines.push(current);
    current = word;
  });
  if (current) lines.push(current);
  return lines;
};

/** True when the title lines fit the width within the line cap. */
const titleFits = ({ ctx, lines, maxWidth, size }: { ctx: Ctx; lines: string[]; maxWidth: number; size: number }): boolean => {
  applyText(ctx, { size, weight: 800, tracking: -size * 0.03 });
  return lines.length <= 2 && lines.every((line) => ctx.measureText(line).width <= maxWidth);
};

/** Largest font size where the title wraps into at most two lines inside `maxWidth`. */
export const fitTitle = ({
  ctx,
  text,
  maxWidth,
  maxLines,
  maxSize,
  minSize,
}: {
  ctx: Ctx;
  text: string;
  maxWidth: number;
  maxLines: number;
  maxSize: number;
  minSize: number;
}): FittedTitle => {
  let best: FittedTitle = { size: minSize, lines: [text] };
  for (let size = maxSize; size >= minSize; size -= 2) {
    const lines = wrapLines(ctx, { text, maxWidth, size, weight: 800, tracking: -size * 0.03 });
    best = { size, lines };
    if (lines.length <= maxLines && titleFits({ ctx, lines, maxWidth, size })) return best;
  }
  return best;
};

/** Draws a wrapped paragraph and returns the y position just below the last line. */
export const drawParagraph = (ctx: Ctx, spec: ParagraphSpec): number => {
  const options = { ...spec, align: spec.align ?? 'left' };
  const lines = wrapLines(ctx, { ...options, maxWidth: spec.maxWidth });
  applyText(ctx, options);
  lines.forEach((line, index) => ctx.fillText(line, spec.x, spec.y + index * spec.lineHeight));
  return spec.y + lines.length * spec.lineHeight;
};

/** Fills and optionally strokes a rounded rectangle. */
export const fillRoundRect = (ctx: Ctx, spec: RoundRectSpec): void => {
  ctx.beginPath();
  ctx.roundRect(spec.x, spec.y, spec.width, spec.height, spec.radius);
  ctx.fillStyle = spec.fill;
  ctx.fill();
  if (spec.stroke) {
    ctx.strokeStyle = spec.stroke;
    ctx.lineWidth = spec.strokeWidth ?? 1.5;
    ctx.stroke();
  }
};

/** Fills and optionally strokes a square-cornered rectangle. */
export const fillRect = (
  ctx: Ctx,
  spec: { x: number; y: number; width: number; height: number; fill: string; stroke?: string; strokeWidth?: number },
): void => {
  ctx.fillStyle = spec.fill;
  ctx.fillRect(spec.x, spec.y, spec.width, spec.height);
  if (spec.stroke) {
    ctx.strokeStyle = spec.stroke;
    ctx.lineWidth = spec.strokeWidth ?? 2;
    ctx.strokeRect(spec.x, spec.y, spec.width, spec.height);
  }
};

/** Strokes the lucide Cloud outline at the given box, matching the top-bar icon. */
export const drawCloudMark = (
  ctx: Ctx,
  spec: { left: number; top: number; width: number; color: string },
): void => {
  const scale = spec.width / CLOUD_MARK_VIEWBOX.width;
  ctx.save();
  ctx.translate(spec.left - CLOUD_MARK_VIEWBOX.x * scale, spec.top - CLOUD_MARK_VIEWBOX.y * scale);
  ctx.scale(scale, scale);
  ctx.lineWidth = CLOUD_MARK_STROKE_WIDTH;
  ctx.strokeStyle = spec.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(CLOUD_MARK_PATH));
  ctx.restore();
};

/** Rounded brand mark square with the lucide Cloud icon, echoing `.app-navbar__brandMark`. */
export const drawBrandMark = ({ ctx, left, top, size, fill, iconColor }: BrandMarkSpec): void => {
  fillRoundRect(ctx, { x: left, y: top, width: size, height: size, radius: size * 0.28, fill });
  const iconWidth = size * 0.64;
  drawCloudMark(ctx, {
    left: left + (size - iconWidth) / 2,
    top: top + (size - iconWidth) / 2,
    width: iconWidth,
    color: iconColor,
  });
};

/** Small print-registration crop ticks in the four corners of the sheet. */
const paintCropMarks = ({ ctx, width, height }: { ctx: Ctx; width: number; height: number }): void => {
  const inset = 22;
  const tick = 16;
  ctx.save();
  ctx.strokeStyle = YIF_COLORS.ink;
  ctx.lineWidth = 2;
  const corners = [
    { x: inset, y: inset, dx: 1, dy: 1 },
    { x: width - inset, y: inset, dx: -1, dy: 1 },
    { x: inset, y: height - inset, dx: 1, dy: -1 },
    { x: width - inset, y: height - inset, dx: -1, dy: -1 },
  ];
  corners.forEach((corner) => {
    ctx.beginPath();
    ctx.moveTo(corner.x, corner.y + corner.dy * tick);
    ctx.lineTo(corner.x, corner.y);
    ctx.lineTo(corner.x + corner.dx * tick, corner.y);
    ctx.moveTo(corner.x + corner.dx * 8, corner.y + corner.dy * 8);
    ctx.lineTo(corner.x + corner.dx * 16, corner.y + corner.dy * 16);
    ctx.stroke();
  });
  ctx.restore();
};

/** Faint halftone dot field on the paper sheet. */
const paintDotGrain = ({ ctx, width, height }: { ctx: Ctx; width: number; height: number }): void => {
  ctx.save();
  ctx.fillStyle = 'rgba(35, 20, 38, 0.05)';
  for (let rowY = 18; rowY < height; rowY += 26) {
    for (let columnX = 18; columnX < width; columnX += 26) {
      ctx.beginPath();
      ctx.arc(columnX, rowY, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
};

/** Paints the card background: warm bone paper, halftone grain, and crop ticks. */
export const paintBackground = (ctx: Ctx, spec: BackgroundSpec): void => {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = YIF_COLORS.paper;
  ctx.fillRect(0, 0, spec.width, spec.height);
  paintDotGrain({ ctx, ...spec });
  paintCropMarks({ ctx, ...spec });
};
