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
  fill: string | CanvasGradient;
  stroke?: string;
  strokeWidth?: number;
}

export interface BackgroundSpec {
  width: number;
  height: number;
}

/** Side margin for the card at story or post size. */
export const cardMargin = ({ compact }: { compact: boolean }): number => (compact ? 60 : 72);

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
  applyText(ctx, { size, weight: 800, tracking: -size * 0.028 });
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
    const lines = wrapLines(ctx, { text, maxWidth, size, weight: 800, tracking: -size * 0.028 });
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

/** Strokes the GFC cloud outline at the given box. */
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

/** Blue and cyan radial glows plus the dark floor gradient. */
const paintCornerGlows = (ctx: Ctx, spec: BackgroundSpec): void => {
  const { width, height } = spec;
  const blueGlow = ctx.createRadialGradient(width * 0.88, height * 0.06, 0, width * 0.88, height * 0.06, width * 0.95);
  blueGlow.addColorStop(0, 'rgba(37, 99, 235, 0.46)');
  blueGlow.addColorStop(0.45, 'rgba(37, 99, 235, 0.12)');
  blueGlow.addColorStop(1, 'rgba(37, 99, 235, 0)');
  ctx.fillStyle = blueGlow;
  ctx.fillRect(0, 0, width, height);

  const cyanGlow = ctx.createRadialGradient(width * 0.04, height * 0.48, 0, width * 0.04, height * 0.48, width * 0.72);
  cyanGlow.addColorStop(0, 'rgba(125, 211, 252, 0.16)');
  cyanGlow.addColorStop(0.6, 'rgba(125, 211, 252, 0.04)');
  cyanGlow.addColorStop(1, 'rgba(125, 211, 252, 0)');
  ctx.fillStyle = cyanGlow;
  ctx.fillRect(0, 0, width, height);

  const floor = ctx.createLinearGradient(0, height * 0.62, 0, height);
  floor.addColorStop(0, 'rgba(5, 15, 26, 0)');
  floor.addColorStop(1, 'rgba(5, 15, 26, 0.92)');
  ctx.fillStyle = floor;
  ctx.fillRect(0, 0, width, height);
};

/** Faint 90px grid lines across the card. */
const paintGrid = (ctx: Ctx, spec: BackgroundSpec): void => {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= spec.width; x += 90) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, spec.height);
    ctx.stroke();
  }
  for (let y = 0; y <= spec.height; y += 90) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(spec.width, y + 0.5);
    ctx.stroke();
  }
};

/** Low-opacity cloud outline watermark in the corner. */
const paintWatermark = (ctx: Ctx, spec: BackgroundSpec): void => {
  ctx.save();
  ctx.globalAlpha = 0.06;
  drawCloudMark(ctx, { left: spec.width - 400, top: spec.height * 0.32, width: 520, color: '#7dd3fc' });
  ctx.restore();
};

/** Paints the card background: navy base, corner glows, faint grid, and watermark cloud. */
export const paintBackground = (ctx: Ctx, spec: BackgroundSpec): void => {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = YIF_COLORS.bg;
  ctx.fillRect(0, 0, spec.width, spec.height);
  paintCornerGlows(ctx, spec);
  paintGrid(ctx, spec);
  paintWatermark(ctx, spec);
};
