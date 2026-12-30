/** The offset-press blocks that make up the SHIFT 2026 share card, from header to footer. */
import { GFC_BRAND, HAZARD_COLORS, YIF_COLORS } from './brand';
import type { HazardSlice, ShiftSummary } from './derive';
import { isSteadyFocus } from './derive';
import { MONTH_SHORT, formatMiles } from './format';
import type { BaseMapPaths } from './mapProjection';
import {
  applyText,
  cardMargin,
  drawBrandMark,
  drawParagraph,
  drawText,
  fillRect,
  fillRoundRect,
  fitTitle,
  measureText,
  type Ctx,
  type FittedTitle,
} from './shareCardPaint';
import { drawShiftWordmark } from './shareCardShift';
import type { ShareCardModel } from './shareCardModel';
import { drawMapTile } from './shareCardTile';

export interface BlockOptions {
  ctx: Ctx;
  model: ShareCardModel;
  width: number;
  top: number;
  compact: boolean;
}

interface BlockWithMap extends BlockOptions {
  map: BaseMapPaths | null;
}

/** Height of the full-bleed stats band. */
export const statsBandHeight = ({ compact }: { compact: boolean }): number => (compact ? 92 : 128);

/** Height of the dense hazard and grade panels. */
export const densePanelHeight = ({ compact }: { compact: boolean }): number => (compact ? 126 : 170);

/** Gap between the dense hazard/grade panels and the months panel. */
export const densePanelGap = ({ compact }: { compact: boolean }): number => (compact ? 18 : 24);

/** Height of the months bar panel. */
export const monthsPanelHeight = ({ compact }: { compact: boolean }): number => (compact ? 124 : 168);

/** Height of the ink footer band. */
export const footerBandHeight = ({ compact }: { compact: boolean }): number => (compact ? 64 : 88);

/** Height of the sparse map row. */
export const sparseRowHeight = ({ compact }: { compact: boolean }): number => {
  const tileWidth = compact ? 388 : 486;
  const tileHeight = Math.round(tileWidth * (360 / 560));
  return tileHeight + Math.max(7, Math.round(tileWidth * 0.018));
};

/** Height of the shift visual: two map tiles or the sparse map row. */
export const shiftVisualHeight = ({ model, width, compact }: { model: ShareCardModel; width: number; compact: boolean }): number => {
  if (!model.shift) return sparseRowHeight({ compact });
  const margin = cardMargin({ compact });
  const gap = compact ? 64 : 84;
  const tileWidth = (width - margin * 2 - gap) / 2;
  const tileHeight = Math.round(tileWidth * (360 / 560));
  const offset = Math.max(7, Math.round(tileWidth * 0.018));
  return tileHeight + offset;
};

/* ------------------------------- Header ------------------------------- */

/** Brand mark, product name, event line, and a right-aligned recap stamp. */
export const drawHeader = ({ ctx, model, width, top, compact }: BlockOptions): void => {
  const margin = cardMargin({ compact });
  const tileSize = compact ? 54 : 68;
  drawBrandMark({
    ctx,
    left: margin,
    top,
    size: tileSize,
    fill: YIF_COLORS.ink,
    iconColor: YIF_COLORS.lime,
  });
  const textX = margin + tileSize + 16;
  drawText(ctx, {
    text: GFC_BRAND.name,
    x: textX,
    y: top + tileSize * 0.48,
    size: compact ? 24 : 30,
    weight: 800,
    color: YIF_COLORS.ink,
  });
  drawText(ctx, {
    text: `YEAR IN FORECASTING · ${model.year}`,
    x: textX,
    y: top + tileSize * 0.84,
    size: compact ? 13 : 16,
    weight: 600,
    family: 'mono',
    tracking: 2.2,
    color: YIF_COLORS.magenta,
  });
  drawText(ctx, {
    text: `GFC RECAP · ${model.year}`,
    x: width - margin,
    y: top + tileSize * 0.62,
    size: compact ? 14 : 17,
    weight: 600,
    family: 'mono',
    tracking: 2,
    color: YIF_COLORS.ink,
    align: 'right',
  });
  const ruleWidth = compact ? 40 : 52;
  fillRect(ctx, {
    x: width - margin - ruleWidth,
    y: top + tileSize * 0.62 + 8,
    width: ruleWidth,
    height: 4,
    fill: YIF_COLORS.magenta,
  });
};

/* ------------------------------ Title block ------------------------------ */

interface TitleLineSpec {
  ctx: Ctx;
  text: string;
  left: number;
  baseline: number;
  size: number;
}

/** Paints one title line in one plate colour at an offset. */
const paintTitlePlate = ({ ctx, text, left, baseline, size }: TitleLineSpec): void => {
  applyText(ctx, { size, weight: 800, tracking: -size * 0.03, color: YIF_COLORS.ink });
  ctx.fillStyle = YIF_COLORS.ink;
  ctx.fillText(text, left, baseline);
};

/** Paints lime and magenta ghost plates under the ink title line. */
const paintTitleLine = ({ ctx, text, left, baseline, size }: TitleLineSpec): void => {
  const plateOffset = Math.max(3, size * 0.045);
  applyText(ctx, { size, weight: 800, tracking: -size * 0.03 });
  ctx.fillStyle = YIF_COLORS.lime;
  ctx.fillText(text, left + plateOffset, baseline + plateOffset);
  ctx.fillStyle = YIF_COLORS.magenta;
  ctx.fillText(text, left - plateOffset * 0.75, baseline - plateOffset * 0.75);
  paintTitlePlate({ ctx, text, left, baseline, size });
};

interface FittedTitlePaint {
  ctx: Ctx;
  fitted: FittedTitle;
  left: number;
  top: number;
}

/** Draws fitted title lines with misregistered plates; returns the bottom y. */
const paintTitleLines = ({ ctx, fitted, left, top }: FittedTitlePaint): number => {
  const lineHeight = fitted.size * 0.98;
  const firstBaseline = top + fitted.size * 0.78;
  fitted.lines.forEach((line, index) => {
    paintTitleLine({ ctx, text: line, left, baseline: firstBaseline + index * lineHeight, size: fitted.size });
  });
  return firstBaseline + lineHeight * (fitted.lines.length - 1) + fitted.size * 0.26;
};

interface TitleBlockTheme {
  wordmarkWidth: number;
  markGap: number;
  kickerSize: number;
  kickerTracking: number;
  kickerGap: number;
  maxSize: number;
  minSize: number;
  basisSize: number;
}

const COMPACT_TITLE_THEME: TitleBlockTheme = {
  wordmarkWidth: 320,
  markGap: 4,
  kickerSize: 13,
  kickerTracking: 2.4,
  kickerGap: 4,
  maxSize: 76,
  minSize: 48,
  basisSize: 21,
};

const STORY_TITLE_THEME: TitleBlockTheme = {
  wordmarkWidth: 560,
  markGap: 10,
  kickerSize: 17,
  kickerTracking: 3,
  kickerGap: 8,
  maxSize: 122,
  minSize: 74,
  basisSize: 27,
};

/** SHIFT wordmark, kicker, fitted title, and basis paragraph; returns the next y. */
export const drawTitleBlock = ({ ctx, model, width, top, compact }: BlockOptions): number => {
  const margin = cardMargin({ compact });
  const contentWidth = width - margin * 2;
  const theme = compact ? COMPACT_TITLE_THEME : STORY_TITLE_THEME;
  const wordmark = drawShiftWordmark({ ctx, x: margin, y: top, width: theme.wordmarkWidth });
  const kickerTop = wordmark.bottom + theme.markGap;
  drawText(ctx, {
    text: model.hasForecastHistory === false ? 'YOUR GFC RECORD' : 'YOUR FORECASTER TYPE',
    x: margin,
    y: kickerTop + theme.kickerSize,
    size: theme.kickerSize,
    weight: 600,
    family: 'mono',
    tracking: theme.kickerTracking,
    color: YIF_COLORS.magenta,
  });
  const titleTop = kickerTop + theme.kickerSize + theme.kickerGap;
  const fitted = fitTitle({
    ctx,
    text: model.title,
    maxWidth: contentWidth,
    maxLines: 2,
    maxSize: theme.maxSize,
    minSize: theme.minSize,
  });
  const afterTitle = paintTitleLines({ ctx, fitted, left: margin, top: titleTop });
  return drawParagraph(ctx, {
    text: model.basis,
    x: margin,
    y: afterTitle + theme.basisSize,
    maxWidth: contentWidth - 16,
    lineHeight: theme.basisSize * 1.34,
    size: theme.basisSize,
    weight: 500,
    color: YIF_COLORS.inkSoft,
  });
};

/* ------------------------------ Shift visual ------------------------------ */

/** Formats a latitude as degrees north or south for tile labels. */
const formatCentreLat = ({ lat }: { lat: number }): string => `${Number(lat.toFixed(1))}°${lat >= 0 ? 'N' : 'S'}`;

interface ShiftTilePaint {
  ctx: Ctx;
  model: ShareCardModel;
  map: BaseMapPaths | null;
  shift: ShiftSummary;
  tile: { x: number; y: number; width: number; height: number };
  layer: 'from' | 'to';
}

/** Draws one of the two shift tiles with its focus stop and offset plate colour. */
const paintShiftTile = ({ ctx, model, map, shift, tile, layer }: ShiftTilePaint): void => {
  const stop = layer === 'from' ? shift.from : shift.to;
  drawMapTile({
    ctx,
    spec: {
      x: tile.x,
      y: tile.y,
      width: tile.width,
      height: tile.height,
      centre: { lat: stop.lat, lon: stop.lon },
      zoom: 4.05,
      focusMonth: stop.month,
      map,
      stops: model.stops,
      label: MONTH_SHORT[stop.month].toUpperCase(),
      sublabel: `${formatCentreLat({ lat: stop.lat })} CENTRE`,
      accent: layer === 'from' ? YIF_COLORS.lime : YIF_COLORS.magenta,
    },
  });
};

/** Rotated distance label sitting in the fault gap between the two tiles. */
const paintFaultLabel = ({
  ctx,
  midX,
  midY,
  miles,
  steady,
  compact,
}: {
  ctx: Ctx;
  midX: number;
  midY: number;
  miles: number;
  steady: boolean;
  compact: boolean;
}): void => {
  const label = steady ? 'SAME AREA' : `ABOUT ${formatMiles({ miles })} MI APART`;
  const size = compact ? 11.5 : 14;
  const style = { size, weight: 600, family: 'mono', tracking: 1.2, color: YIF_COLORS.ink } as const;
  const textWidth = measureText(ctx, { text: label, x: 0, y: 0, ...style });
  ctx.save();
  ctx.translate(midX, midY);
  ctx.rotate(-Math.PI / 2);
  fillRect(ctx, {
    x: -textWidth / 2 - 8,
    y: -size * 0.92,
    width: textWidth + 16,
    height: size * 1.84,
    fill: YIF_COLORS.lime,
  });
  drawText(ctx, { text: label, x: 0, y: 1, ...style, align: 'center', baseline: 'middle' });
  ctx.restore();
};

/** Two side-by-side map tiles with a measured fault gap between them. */
const drawShiftTiles = ({ ctx, model, width, top, compact, map }: BlockWithMap): number => {
  const shift = model.shift;
  if (!shift) return top;
  const margin = cardMargin({ compact });
  const gap = compact ? 64 : 84;
  const tileW = (width - margin * 2 - gap) / 2;
  const tileH = Math.round(tileW * (360 / 560));
  const tileY = top;
  const offset = Math.max(7, Math.round(tileW * 0.018));
  paintShiftTile({
    ctx,
    model,
    map,
    shift,
    tile: { x: margin, y: tileY, width: tileW, height: tileH },
    layer: 'from',
  });
  paintShiftTile({
    ctx,
    model,
    map,
    shift,
    tile: { x: margin + tileW + gap, y: tileY, width: tileW, height: tileH },
    layer: 'to',
  });
  paintFaultLabel({
    ctx,
    midX: margin + tileW + gap / 2,
    midY: tileY + tileH / 2,
    miles: shift.miles,
    steady: isSteadyFocus(shift),
    compact,
  });
  return tileY + tileH + offset;
};

/** Sparse-mode row: wide map tile on the left and the summary blurb on the right. */
const drawSparseRow = ({ ctx, model, width, top, compact, map }: BlockWithMap): number => {
  const margin = cardMargin({ compact });
  const contentWidth = width - margin * 2;
  const tileW = compact ? 388 : 486;
  const tileH = Math.round(tileW * (360 / 560));
  drawMapTile({
    ctx,
    spec: {
      x: margin,
      y: top,
      width: tileW,
      height: tileH,
      centre: { lat: 38, lon: -96 },
      zoom: 2,
      focusMonth: -1,
      map,
      stops: [],
      label: 'THE MAP',
      sublabel: 'STILL WIDE OPEN',
      accent: YIF_COLORS.lime,
    },
  });
  const textLeft = margin + tileW + (compact ? 26 : 36);
  const textWidth = contentWidth - tileW - (compact ? 26 : 36);
  const blurbSize = compact ? 25 : 38;
  drawParagraph(ctx, {
    text: model.blurb,
    x: textLeft,
    y: top + blurbSize * 0.86,
    maxWidth: textWidth,
    lineHeight: blurbSize * 1.22,
    size: blurbSize,
    weight: 700,
    color: YIF_COLORS.ink,
  });
  const ruleY = top + tileH - 10;
  fillRect(ctx, { x: textLeft, y: ruleY, width: Math.min(textWidth, compact ? 120 : 170), height: 10, fill: YIF_COLORS.magenta });
  return top + tileH + Math.max(7, Math.round(tileW * 0.018));
};

/** Draws the sparse map row or the two-tile shift visual. */
export const drawShiftVisual = (options: BlockWithMap): number =>
  options.model.shift ? drawShiftTiles(options) : drawSparseRow(options);

/* ------------------------------ Stats band ------------------------------ */

interface StatColumnOptions {
  ctx: Ctx;
  stat: { value: number; label: string };
  left: number;
  top: number;
  bandHeight: number;
  compact: boolean;
  index: number;
}

/** One stat column: huge bone number on the ink band with a lime mono label. */
const paintStatDivider = ({ ctx, left, top, bandHeight, compact }: Omit<StatColumnOptions, 'stat' | 'index'>): void => {
  ctx.save();
  ctx.strokeStyle = 'rgba(248, 242, 231, 0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(left - (compact ? 18 : 26), top + 22);
  ctx.lineTo(left - (compact ? 18 : 26), top + bandHeight - 18);
  ctx.stroke();
  ctx.restore();
};

const paintStatValue = ({ ctx, stat, left, top, compact }: Omit<StatColumnOptions, 'bandHeight' | 'index'>): void => {
  drawText(ctx, {
    text: String(stat.value),
    x: left,
    y: top + (compact ? 56 : 82),
    size: compact ? 52 : 76,
    weight: 800,
    tracking: -1.6,
    color: YIF_COLORS.bone,
  });
};

const paintStatLabel = ({ ctx, stat, left, top, bandHeight, compact }: Omit<StatColumnOptions, 'index'>): void => {
  drawText(ctx, {
    text: stat.label.toUpperCase(),
    x: left + 2,
    y: top + bandHeight - (compact ? 16 : 20),
    size: stat.label.length > 24 ? 9 : compact ? 12.5 : 15.5,
    weight: 600,
    family: 'mono',
    tracking: stat.label.length > 24 ? 0 : 1.8,
    color: YIF_COLORS.lime,
  });
};

const paintStatColumn = ({ ctx, stat, left, top, bandHeight, compact, index }: StatColumnOptions): void => {
  if (index > 0) {
    paintStatDivider({ ctx, left, top, bandHeight, compact });
  }
  paintStatValue({ ctx, stat, left, top, compact });
  paintStatLabel({ ctx, stat, left, top, bandHeight, compact });
};

/** Full-bleed ink stats band with a lime top rule; returns the y below it. */
export const drawStatsBand = ({ ctx, model, width, top, compact }: BlockOptions): number => {
  const bandHeight = statsBandHeight({ compact });
  fillRect(ctx, { x: 0, y: top, width, height: bandHeight, fill: YIF_COLORS.ink });
  fillRect(ctx, { x: 0, y: top, width, height: 4, fill: YIF_COLORS.lime });
  const margin = cardMargin({ compact });
  const columnWidth = (width - margin * 2) / model.stats.length;
  model.stats.forEach((stat, index) =>
    paintStatColumn({
      ctx,
      stat,
      left: margin + columnWidth * index,
      top,
      bandHeight,
      compact,
      index,
    }),
  );
  return top + bandHeight;
};

/* ------------------------------ Recap panels ------------------------------ */

/** Paper panel with an ink border and a hard offset accent block behind it. */
const paintPanelBox = ({
  ctx,
  x,
  y,
  width,
  height,
  accent,
}: {
  ctx: Ctx;
  x: number;
  y: number;
  width: number;
  height: number;
  accent: string;
}): void => {
  fillRect(ctx, { x: x + 8, y: y + 8, width, height, fill: accent });
  fillRect(ctx, { x, y, width, height, fill: YIF_COLORS.paperLift });
  ctx.save();
  ctx.strokeStyle = YIF_COLORS.ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 1.5, y + 1.5, width - 3, height - 3);
  ctx.restore();
};

/** Small mono uppercase heading inside a recap panel. */
const paintPanelTitle = ({
  ctx,
  text,
  left,
  baseline,
  compact,
}: {
  ctx: Ctx;
  text: string;
  left: number;
  baseline: number;
  compact: boolean;
}): void => {
  drawText(ctx, {
    text,
    x: left,
    y: baseline,
    size: compact ? 12.5 : 15.5,
    weight: 700,
    family: 'mono',
    tracking: 2.2,
    color: YIF_COLORS.ink,
  });
};

interface HazardRowTheme {
  pad: number;
  labelOffsetX: number;
  barOffsetX: number;
  barRightInset: number;
  barHeight: number;
  dotRadius: number;
  labelOffsetY: number;
  labelSize: number;
  valueOffsetY: number;
  valueSize: number;
}

const COMPACT_HAZARD_ROW_THEME: HazardRowTheme = {
  pad: 18,
  labelOffsetX: 16,
  barOffsetX: 132,
  barRightInset: 58,
  barHeight: 11,
  dotRadius: 5.5,
  labelOffsetY: 4,
  labelSize: 12.5,
  valueOffsetY: 5,
  valueSize: 17,
};

const STORY_HAZARD_ROW_THEME: HazardRowTheme = {
  pad: 24,
  labelOffsetX: 20,
  barOffsetX: 164,
  barRightInset: 68,
  barHeight: 15,
  dotRadius: 7,
  labelOffsetY: 6,
  labelSize: 15.5,
  valueOffsetY: 7,
  valueSize: 22,
};

interface HazardRowGeometry {
  left: number;
  panelWidth: number;
  rowsTop: number;
  rowGap: number;
  theme: HazardRowTheme;
}

/** One hazard dot, label, flat bar, and percentage row. */
const paintHazardRow = ({
  ctx,
  slice,
  index,
  geometry,
}: {
  ctx: Ctx;
  slice: HazardSlice;
  index: number;
  geometry: HazardRowGeometry;
}): void => {
  const { left, panelWidth, rowsTop, rowGap, theme } = geometry;
  const rowY = rowsTop + index * rowGap;
  const labelX = left + theme.pad + theme.labelOffsetX;
  const valueRight = left + panelWidth - theme.pad;
  const barLeft = left + theme.barOffsetX;
  const barWidth = valueRight - barLeft - theme.barRightInset;
  const barTop = rowY - theme.barHeight / 2;
  ctx.beginPath();
  ctx.arc(left + theme.pad, rowY, theme.dotRadius, 0, Math.PI * 2);
  ctx.fillStyle = HAZARD_COLORS[slice.key];
  ctx.fill();
  drawText(ctx, {
    text: slice.key.toUpperCase(),
    x: labelX,
    y: rowY + theme.labelOffsetY,
    size: theme.labelSize,
    weight: 600,
    family: 'mono',
    tracking: 1.1,
    color: YIF_COLORS.ink,
  });
  fillRect(ctx, { x: barLeft, y: barTop, width: barWidth, height: theme.barHeight, fill: YIF_COLORS.paperDeep });
  fillRect(ctx, {
    x: barLeft,
    y: barTop,
    width: Math.max(6, (barWidth * slice.share) / 100),
    height: theme.barHeight,
    fill: HAZARD_COLORS[slice.key],
  });
  drawText(ctx, {
    text: `${slice.share}%`,
    x: valueRight,
    y: rowY + theme.valueOffsetY,
    size: theme.valueSize,
    weight: 700,
    color: YIF_COLORS.ink,
    align: 'right',
  });
};

/** Hazard mix panel with its three rows. */
const drawHazardPanel = ({
  ctx,
  model,
  x,
  y,
  width,
  height,
  compact,
}: {
  ctx: Ctx;
  model: ShareCardModel;
  x: number;
  y: number;
  width: number;
  height: number;
  compact: boolean;
}): void => {
  paintPanelBox({ ctx, x, y, width, height, accent: YIF_COLORS.lime });
  const pad = compact ? 18 : 24;
  paintPanelTitle({ ctx, text: 'HAZARD MIX', left: x + pad, baseline: y + (compact ? 24 : 31), compact });
  const geometry: HazardRowGeometry = {
    left: x,
    panelWidth: width,
    rowsTop: y + (compact ? 50 : 64),
    rowGap: compact ? 25 : 34,
    theme: compact ? COMPACT_HAZARD_ROW_THEME : STORY_HAZARD_ROW_THEME,
  };
  (model.hazards ?? []).forEach((slice, index) => paintHazardRow({ ctx, slice, index, geometry }));
};

interface GradeValueOptions {
  ctx: Ctx;
  graded: NonNullable<ShareCardModel['graded']>;
  x: number;
  y: number;
  height: number;
  compact: boolean;
}

/** Offset double-plate grade stamp with the grade letter. */
const paintGradeStamp = ({ ctx, graded, x, y, compact }: GradeValueOptions): void => {
  const pad = compact ? 18 : 24;
  const stampSize = compact ? 62 : 86;
  const stampTop = y + (compact ? 46 : 64);
  const left = x + pad;
  fillRect(ctx, { x: left + 5, y: stampTop + 5, width: stampSize, height: stampSize, fill: YIF_COLORS.magenta });
  fillRect(ctx, { x: left, y: stampTop, width: stampSize, height: stampSize, fill: YIF_COLORS.paperLift });
  ctx.save();
  ctx.strokeStyle = YIF_COLORS.ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(left + 1.5, stampTop + 1.5, stampSize - 3, stampSize - 3);
  ctx.restore();
  fillRoundRect(ctx, {
    x: left + 7,
    y: stampTop + 7,
    width: stampSize - 14,
    height: stampSize - 14,
    radius: 0,
    fill: YIF_COLORS.paperLift,
    stroke: YIF_COLORS.ink,
    strokeWidth: 1.5,
  });
  drawText(ctx, {
    text: graded.grade,
    x: left + stampSize / 2,
    y: stampTop + stampSize / 2 + 1,
    size: compact ? 40 : 58,
    weight: 800,
    tracking: -2,
    color: YIF_COLORS.ink,
    align: 'center',
    baseline: 'middle',
  });
};

/** Date and graded-count lines beside the grade stamp. */
const paintGradeFacts = ({ ctx, graded, x, y, compact }: GradeValueOptions): void => {
  const pad = compact ? 18 : 24;
  const stampSize = compact ? 62 : 86;
  const textLeft = x + pad + stampSize + (compact ? 14 : 20);
  drawText(ctx, {
    text: graded.date,
    x: textLeft,
    y: y + (compact ? 74 : 96),
    size: compact ? 21 : 27,
    weight: 800,
    color: YIF_COLORS.ink,
  });
  drawText(ctx, {
    text: `${graded.count} graded · ${graded.hazard}`,
    x: textLeft,
    y: y + (compact ? 98 : 126),
    size: compact ? 12.5 : 15,
    weight: 500,
    family: 'mono',
    color: YIF_COLORS.inkSoft,
  });
};

/** Best graded day panel, or an empty state when nothing was graded. */
const drawGradePanel = ({
  ctx,
  model,
  x,
  y,
  width,
  height,
  compact,
}: {
  ctx: Ctx;
  model: ShareCardModel;
  x: number;
  y: number;
  width: number;
  height: number;
  compact: boolean;
}): void => {
  paintPanelBox({ ctx, x, y, width, height, accent: YIF_COLORS.magenta });
  const pad = compact ? 18 : 24;
  paintPanelTitle({
    ctx,
    text: model.graded ? 'BEST GRADED DAY' : 'GRADED FORECASTS',
    left: x + pad,
    baseline: y + (compact ? 24 : 31),
    compact,
  });
  if (model.graded) {
    paintGradeStamp({ ctx, graded: model.graded, x, y, height, compact });
    paintGradeFacts({ ctx, graded: model.graded, x, y, height, compact });
    return;
  }
  drawText(ctx, {
    text: model.gradedCount ? `${model.gradedCount} grade cards` : 'No grade cards recorded',
    x: x + pad,
    y: y + height - (compact ? 34 : 44),
    size: compact ? 22 : 28,
    weight: 800,
    color: YIF_COLORS.ink,
  });
};

/** Hazard mix and best-graded-day panels side by side, or grades alone; returns the y below the panels. */
export const drawDensePanel = ({ ctx, model, width, top, compact }: BlockOptions): number => {
  const margin = cardMargin({ compact });
  const contentWidth = width - margin * 2;
  const panelHeight = densePanelHeight({ compact });
  const gap = densePanelGap({ compact });
  const gradeWidth = model.hazards ? Math.round(contentWidth * (compact ? 0.36 : 0.37)) : contentWidth;
  const hazardsWidth = contentWidth - gradeWidth - gap;
  if (model.hazards) {
    drawHazardPanel({ ctx, model, x: margin, y: top, width: hazardsWidth, height: panelHeight, compact });
  }
  drawGradePanel({
    ctx,
    model,
    x: margin + contentWidth - gradeWidth,
    y: top,
    width: gradeWidth,
    height: panelHeight,
    compact,
  });
  return top + panelHeight;
};

interface MonthGeometry {
  chartLeft: number;
  columnWidth: number;
  baseline: number;
  max: number;
  maxBar: number;
  peakMonths: ReadonlyArray<number>;
  monthSize: number;
  monthOffset: number;
  countSize: number;
  countGap: number;
}

interface MonthPalette {
  panelHeight: number;
  baselineInset: number;
  titleOffset: number;
  monthSize: number;
  monthOffset: number;
  countSize: number;
  countGap: number;
  maxBar: number;
}

const COMPACT_MONTH_PALETTE: MonthPalette = {
  panelHeight: 124,
  baselineInset: 24,
  titleOffset: 25,
  monthSize: 10.5,
  monthOffset: 16,
  countSize: 11.5,
  countGap: 5,
  maxBar: 48,
};

const STORY_MONTH_PALETTE: MonthPalette = {
  panelHeight: 168,
  baselineInset: 30,
  titleOffset: 32,
  monthSize: 12.5,
  monthOffset: 19,
  countSize: 14.5,
  countGap: 7,
  maxBar: 76,
};

/** Bar height for a month count, keeping empty months visible. */
const monthBarHeight = ({ count, max, maxBar }: { count: number; max: number; maxBar: number }): number =>
  count === 0 ? 4 : Math.max(8, (count / max) * maxBar);

interface MonthBarOptions {
  ctx: Ctx;
  month: { month: number; count: number };
  index: number;
  geometry: MonthGeometry;
}

/** One square-ended month bar, peak marker, count, and month label. */
const paintMonthBar = ({ ctx, month, index, geometry }: MonthBarOptions): void => {
  const columnLeft = geometry.chartLeft + geometry.columnWidth * index;
  const barWidth = geometry.columnWidth * 0.62;
  const barLeft = columnLeft + (geometry.columnWidth - barWidth) / 2;
  const barHeight = monthBarHeight({ count: month.count, max: geometry.max, maxBar: geometry.maxBar });
  const isPeak = geometry.peakMonths.includes(month.month);
  const barTop = geometry.baseline - barHeight;
  if (isPeak) {
    fillRect(ctx, { x: barLeft + 4, y: barTop + 4, width: barWidth, height: barHeight, fill: YIF_COLORS.lime });
  }
  fillRect(ctx, {
    x: barLeft,
    y: barTop,
    width: barWidth,
    height: Math.max(4, barHeight),
    fill: isPeak ? YIF_COLORS.magenta : month.count === 0 ? YIF_COLORS.paperDeep : YIF_COLORS.ink,
  });
  if (month.count > 0) {
    drawText(ctx, {
      text: String(month.count),
      x: columnLeft + geometry.columnWidth / 2,
      y: barTop - geometry.countGap,
      size: geometry.countSize,
      weight: 700,
      family: 'mono',
      color: YIF_COLORS.ink,
      align: 'center',
    });
  }
  drawText(ctx, {
    text: MONTH_SHORT[month.month].toUpperCase(),
    x: columnLeft + geometry.columnWidth / 2,
    y: geometry.baseline + geometry.monthOffset,
    size: geometry.monthSize,
    weight: 600,
    family: 'mono',
    tracking: 0.4,
    color: isPeak ? YIF_COLORS.magenta : YIF_COLORS.inkSoft,
    align: 'center',
  });
};

/** Monthly bar panel; returns the y below it. */
export const drawMonthsPanel = ({ ctx, model, width, top, compact }: BlockOptions): number => {
  const margin = cardMargin({ compact });
  const panelWidth = width - margin * 2;
  const palette = compact ? COMPACT_MONTH_PALETTE : STORY_MONTH_PALETTE;
  paintPanelBox({ ctx, x: margin, y: top, width: panelWidth, height: palette.panelHeight, accent: YIF_COLORS.lime });
  const pad = compact ? 18 : 24;
  paintPanelTitle({
    ctx,
    text: 'FORECASTS BY MONTH',
    left: margin + pad,
    baseline: top + palette.titleOffset,
    compact,
  });
  const chartLeft = margin + pad + 4;
  const geometry: MonthGeometry = {
    chartLeft,
    columnWidth: (panelWidth - pad * 2 - 8) / 12,
    baseline: top + palette.panelHeight - palette.baselineInset,
    max: Math.max(1, ...model.months.map((month) => month.count)),
    maxBar: palette.maxBar,
    peakMonths: model.peakMonths,
    monthSize: palette.monthSize,
    monthOffset: palette.monthOffset,
    countSize: palette.countSize,
    countGap: palette.countGap,
  };
  model.months.forEach((month, index) => paintMonthBar({ ctx, month, index, geometry }));
  return top + palette.panelHeight;
};

/* -------------------------------- Footer -------------------------------- */

/** Full-bleed ink footer with the brand mark, product name, and site address. */
export const drawFooter = ({
  ctx,
  width,
  height,
  compact,
}: {
  ctx: Ctx;
  width: number;
  height: number;
  compact: boolean;
}): void => {
  const bandHeight = footerBandHeight({ compact });
  const top = height - bandHeight;
  fillRect(ctx, { x: 0, y: top, width, height: bandHeight, fill: YIF_COLORS.ink });
  fillRect(ctx, { x: 0, y: top, width, height: 4, fill: YIF_COLORS.magenta });
  const margin = cardMargin({ compact });
  const markSize = compact ? 34 : 44;
  drawBrandMark({
    ctx,
    left: margin,
    top: top + (bandHeight - markSize) / 2,
    size: markSize,
    fill: YIF_COLORS.lime,
    iconColor: YIF_COLORS.ink,
  });
  drawText(ctx, {
    text: GFC_BRAND.name,
    x: margin + markSize + 14,
    y: top + bandHeight / 2 + 1,
    size: compact ? 17 : 21,
    weight: 700,
    color: YIF_COLORS.bone,
    baseline: 'middle',
  });
  drawText(ctx, {
    text: GFC_BRAND.site,
    x: width - margin,
    y: top + bandHeight / 2 + 1,
    size: compact ? 27 : 35,
    weight: 800,
    tracking: -0.6,
    color: YIF_COLORS.lime,
    align: 'right',
    baseline: 'middle',
  });
};
