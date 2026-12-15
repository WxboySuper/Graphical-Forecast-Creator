/** The visual blocks that make up a share card, from header to footer. */
import { GFC_BRAND, HAZARD_COLORS, YIF_COLORS } from './brand';
import type { HazardSlice, ShiftSummary } from './derive';
import { MONTH_SHORT, formatMiles } from './format';
import type { BaseMapPaths } from './mapProjection';
import {
  applyText,
  cardMargin,
  drawCloudMark,
  drawParagraph,
  drawText,
  fillRoundRect,
  fitTitle,
  measureText,
  type Ctx,
  type FittedTitle,
} from './shareCardPaint';
import type { ShareCardModel } from './shareCardModel';
import { drawMapTile } from './shareCardTile';

export interface BlockOptions {
  ctx: Ctx;
  model: ShareCardModel;
  width: number;
  top: number;
  compact: boolean;
}

interface Point {
  x: number;
  y: number;
}

/* ------------------------------- Header ------------------------------- */

/** Rounded tile with the cloud mark beside the brand name. */
const paintBrandTile = ({ ctx, left, top, size }: { ctx: Ctx; left: number; top: number; size: number }): void => {
  fillRoundRect(ctx, {
    x: left,
    y: top,
    width: size,
    height: size,
    radius: size * 0.28,
    fill: 'rgba(125, 211, 252, 0.1)',
    stroke: 'rgba(125, 211, 252, 0.28)',
    strokeWidth: 2,
  });
  drawCloudMark(ctx, { left: left + size * 0.19, top: top + size * 0.2, width: size * 0.62, color: YIF_COLORS.ink });
};

/** Brand row with product name and event label. */
export const drawHeader = ({ ctx, model, width, top, compact }: BlockOptions): void => {
  const margin = cardMargin({ compact });
  const tile = compact ? 64 : 84;
  paintBrandTile({ ctx, left: margin, top, size: tile });
  drawText(ctx, {
    text: GFC_BRAND.name,
    x: margin + tile + 20,
    y: top + tile * 0.46,
    size: compact ? 27 : 34,
    weight: 700,
    color: YIF_COLORS.ink,
  });
  drawText(ctx, {
    text: `YEAR IN FORECASTING · ${model.year}`,
    x: margin + tile + 20,
    y: top + tile * 0.86,
    size: compact ? 17 : 21,
    weight: 600,
    family: 'mono',
    tracking: compact ? 3 : 3.5,
    color: YIF_COLORS.cyan,
  });
  drawText(ctx, {
    text: `GFC ${model.year}`,
    x: width - margin,
    y: top + tile * 0.66,
    size: compact ? 20 : 24,
    weight: 600,
    family: 'mono',
    tracking: 3,
    color: YIF_COLORS.inkSoft,
    align: 'right',
  });
};

/* ------------------------------ Title block ------------------------------ */

/** Small mono kicker above the type title. */
const paintTitleKicker = ({ ctx, x, y, compact }: { ctx: Ctx; x: number; y: number; compact: boolean }): void => {
  drawText(ctx, {
    text: 'YOUR FORECASTER TYPE',
    x,
    y,
    size: compact ? 21 : 27,
    weight: 600,
    family: 'mono',
    tracking: compact ? 5 : 6,
    color: YIF_COLORS.cyan,
  });
};

/** Draws the fitted gradient title lines and returns the next y. */
const paintTitleLines = ({
  ctx,
  fitted,
  x,
  firstBaseline,
}: {
  ctx: Ctx;
  fitted: FittedTitle;
  x: number;
  firstBaseline: number;
}): number => {
  const lineHeight = fitted.size * 1.02;
  const gradient = ctx.createLinearGradient(
    0,
    firstBaseline - fitted.size,
    0,
    firstBaseline + lineHeight * (fitted.lines.length - 1) + fitted.size * 0.3,
  );
  gradient.addColorStop(0, '#ffffff');
  gradient.addColorStop(1, '#a9dcf5');
  applyText(ctx, { size: fitted.size, weight: 800, tracking: -fitted.size * 0.028 });
  ctx.fillStyle = gradient;
  fitted.lines.forEach((line, index) => ctx.fillText(line, x, firstBaseline + index * lineHeight));
  return firstBaseline + lineHeight * fitted.lines.length;
};

/** Kicker, fitted title, and basis paragraph; returns the next y. */
export const drawTitleBlock = ({ ctx, model, width, top, compact }: BlockOptions): number => {
  const margin = cardMargin({ compact });
  const maxWidth = width - margin * 2;
  paintTitleKicker({ ctx, x: margin, y: top + (compact ? 24 : 32), compact });
  const fitted = fitTitle({
    ctx,
    text: model.title,
    maxWidth,
    maxLines: 2,
    maxSize: compact ? 108 : 148,
    minSize: compact ? 66 : 76,
  });
  const firstBaseline = top + (compact ? 54 : 68) + fitted.size * 0.86;
  const afterTitle = paintTitleLines({ ctx, fitted, x: margin, firstBaseline });
  const basisSize = compact ? 26 : 32;
  return drawParagraph(ctx, {
    text: model.basis,
    x: margin,
    y: afterTitle + 10,
    maxWidth: maxWidth - 30,
    lineHeight: basisSize * 1.32,
    size: basisSize,
    weight: 500,
    color: YIF_COLORS.cardMuted,
  });
};

/* ------------------------------ Shift visual ------------------------------ */

/** Sparse-mode map panel and summary line instead of the shift tiles. */
const drawSparseMapPanel = ({ ctx, model, width, top, compact, map }: BlockOptions & { map: BaseMapPaths | null }): number => {
  const margin = cardMargin({ compact });
  const panelH = compact ? 250 : 350;
  drawMapTile({
    ctx,
    spec: {
      x: margin,
      y: top,
      width: width - margin * 2,
      height: panelH,
      radius: compact ? 24 : 30,
      centre: { lat: 38, lon: -96 },
      zoom: compact ? 2.2 : 2.35,
      focusMonth: -1,
      map,
      stops: [],
      label: 'THE MAP',
      sublabel: 'STILL WIDE OPEN',
    },
  });
  drawText(ctx, {
    text: model.blurb,
    x: margin,
    y: top + panelH + (compact ? 38 : 54),
    size: compact ? 25 : 31,
    weight: 500,
    color: YIF_COLORS.cardMuted,
  });
  return top + panelH + (compact ? 52 : 70);
};

interface ShiftTileLayout {
  tileW: number;
  tileH: number;
  bottomX: number;
  bottomY: number;
  topX: number;
  topY: number;
}

/** Tile sizes and positions for the two overlapping shift tiles. */
const shiftTileLayout = ({ width, top, compact }: { width: number; top: number; compact: boolean }): ShiftTileLayout => {
  const tileW = compact ? 396 : 500;
  return {
    tileW,
    tileH: Math.round(tileW * (360 / 560)),
    bottomX: compact ? 72 : 82,
    bottomY: top + (compact ? 112 : 164),
    topX: width - (compact ? 68 : 88) - tileW,
    topY: top + (compact ? 10 : 18),
  };
};

/** Formats a latitude as degrees north or south for tile labels. */
const formatCentreLat = ({ lat }: { lat: number }): string => `${Number(lat.toFixed(1))}°${lat >= 0 ? 'N' : 'S'}`;

interface ShiftTilePaint {
  ctx: Ctx;
  model: ShareCardModel;
  map: BaseMapPaths | null;
  shift: ShiftSummary;
  layout: ShiftTileLayout;
  layer: 'from' | 'to';
}

/** Draws one of the two shift tiles with its focus stop. */
const paintShiftTile = ({ ctx, model, map, shift, layout, layer }: ShiftTilePaint): void => {
  const stop = layer === 'from' ? shift.from : shift.to;
  drawMapTile({
    ctx,
    spec: {
      x: layer === 'from' ? layout.bottomX : layout.topX,
      y: layer === 'from' ? layout.bottomY : layout.topY,
      width: layout.tileW,
      height: layout.tileH,
      radius: 30,
      centre: { lat: stop.lat, lon: stop.lon },
      zoom: 4.1,
      focusMonth: stop.month,
      map,
      stops: model.stops,
      label: MONTH_SHORT[stop.month].toUpperCase(),
      sublabel: `${formatCentreLat({ lat: stop.lat })} CENTRE`,
    },
  });
};

/** Centres of the two shift tiles for the measuring line. */
const connectorPoints = ({ layout }: { layout: ShiftTileLayout }): { from: Point; to: Point } => ({
  from: { x: layout.bottomX + layout.tileW / 2, y: layout.bottomY + layout.tileH / 2 },
  to: { x: layout.topX + layout.tileW / 2, y: layout.topY + layout.tileH / 2 },
});

/** Dashed measuring line between the two focus centres. */
const paintConnectorLine = ({ ctx, points }: { ctx: Ctx; points: { from: Point; to: Point } }): void => {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(points.from.x, points.from.y);
  ctx.lineTo(points.to.x, points.to.y);
  ctx.strokeStyle = 'rgba(238, 243, 245, 0.92)';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 10]);
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
};

/** Ink dots at both ends of the measuring line. */
const paintConnectorDots = ({ ctx, dots }: { ctx: Ctx; dots: Point[] }): void => {
  dots.forEach((dot) => {
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 10, 0, Math.PI * 2);
    ctx.fillStyle = YIF_COLORS.ink;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 17, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(238, 243, 245, 0.75)';
    ctx.lineWidth = 2;
    ctx.stroke();
  });
};

interface PillSpec {
  ctx: Ctx;
  label: string;
  midX: number;
  midY: number;
  compact: boolean;
}

/** Rounded label showing the distance between the centres. */
const paintConnectorPill = ({ ctx, label, midX, midY, compact }: PillSpec): void => {
  const style = { size: compact ? 21 : 27, weight: 600, family: 'mono', tracking: 0.3, color: YIF_COLORS.ink } as const;
  const pillW = measureText(ctx, { text: label, x: 0, y: 0, ...style }) + (compact ? 36 : 44);
  const pillH = compact ? 46 : 58;
  const pillX = midX - pillW / 2;
  const pillY = midY + (compact ? 22 : 30);
  fillRoundRect(ctx, {
    x: pillX,
    y: pillY,
    width: pillW,
    height: pillH,
    radius: pillH / 2,
    fill: 'rgba(8, 21, 34, 0.94)',
    stroke: 'rgba(125, 211, 252, 0.55)',
    strokeWidth: 2,
  });
  drawText(ctx, { text: label, x: pillX + pillW / 2, y: pillY + pillH / 2 + 1, ...style, align: 'center', baseline: 'middle' });
};

/** Draws the sparse map panel or the two-tile shift visual. */
export const drawShiftVisual = ({ ctx, model, width, top, compact, map }: BlockOptions & { map: BaseMapPaths | null }): number => {
  const { shift } = model;
  if (!shift) return drawSparseMapPanel({ ctx, model, width, top, compact, map });
  const layout = shiftTileLayout({ width, top, compact });
  paintShiftTile({ ctx, model, map, shift, layout, layer: 'from' });
  paintShiftTile({ ctx, model, map, shift, layout, layer: 'to' });
  const points = connectorPoints({ layout });
  paintConnectorLine({ ctx, points });
  paintConnectorDots({ ctx, dots: [points.from, points.to] });
  paintConnectorPill({
    ctx,
    label: `≈ ${formatMiles({ miles: shift.miles })} mi apart`,
    midX: (points.from.x + points.to.x) / 2,
    midY: (points.from.y + points.to.y) / 2,
    compact,
  });
  return layout.bottomY + layout.tileH + (compact ? 24 : 32);
};

/* ------------------------------ Stats band ------------------------------ */

interface StatColumnOptions {
  ctx: Ctx;
  stat: { value: number; label: string };
  x: number;
  top: number;
  compact: boolean;
  bandHeight: number;
  index: number;
}

/** Thin vertical divider between stat columns. */
const paintStatDivider = ({ ctx, x, top, bandHeight }: { ctx: Ctx; x: number; top: number; bandHeight: number }): void => {
  ctx.beginPath();
  ctx.moveTo(x - 14, top + 8);
  ctx.lineTo(x - 14, top + bandHeight - 14);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();
};

/** One stat value and mono label with an optional divider. */
const paintStatColumn = ({ ctx, stat, x, top, compact, bandHeight, index }: StatColumnOptions): void => {
  const numberSize = compact ? 62 : 88;
  if (index > 0) paintStatDivider({ ctx, x, top, bandHeight });
  const numberBaseline = top + numberSize * 0.86;
  drawText(ctx, {
    text: String(stat.value),
    x,
    y: numberBaseline,
    size: numberSize,
    weight: 800,
    tracking: -numberSize * 0.03,
    color: YIF_COLORS.ink,
  });
  drawText(ctx, {
    text: stat.label.toUpperCase(),
    x,
    y: numberBaseline + (compact ? 34 : 42),
    size: compact ? 18 : 22,
    weight: 600,
    family: 'mono',
    tracking: compact ? 2 : 2.5,
    color: YIF_COLORS.cyan,
  });
};

/** Three-column stats band; returns the y below it. */
export const drawStatsBand = ({ ctx, model, width, top, compact }: BlockOptions): number => {
  const margin = cardMargin({ compact });
  const columnWidth = (width - margin * 2) / model.stats.length;
  const bandHeight = compact ? 104 : 134;
  model.stats.forEach((stat, index) =>
    paintStatColumn({ ctx, stat, x: margin + columnWidth * index, top, compact, bandHeight, index }),
  );
  return top + bandHeight;
};

/* ------------------------------ Recap panels ------------------------------ */

/** Glass panel background with border used by recap panels. */
const paintPanelBox = ({
  ctx,
  x,
  y,
  width,
  height,
  radius,
}: {
  ctx: Ctx;
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}): void => {
  fillRoundRect(ctx, {
    x,
    y,
    width,
    height,
    radius,
    fill: 'rgba(14, 32, 51, 0.78)',
    stroke: 'rgba(125, 211, 252, 0.2)',
    strokeWidth: 1.5,
  });
};

/** Small mono heading inside a recap panel. */
const paintPanelTitle = ({
  ctx,
  text,
  x,
  y,
  compact,
}: {
  ctx: Ctx;
  text: string;
  x: number;
  y: number;
  compact: boolean;
}): void => {
  drawText(ctx, {
    text,
    x,
    y,
    size: compact ? 17 : 20,
    weight: 600,
    family: 'mono',
    tracking: 3,
    color: YIF_COLORS.cyan,
  });
};

interface HazardRowGeometry {
  margin: number;
  panelWidth: number;
  rowsTop: number;
  rowGap: number;
  compact: boolean;
}

/** One hazard dot, label, bar, and percentage row. */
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
  const { margin, panelWidth, rowsTop, rowGap, compact } = geometry;
  const rowY = rowsTop + index * rowGap;
  const barX = margin + (compact ? 160 : 176);
  const barW = panelWidth - (compact ? 160 : 176) - (compact ? 84 : 90);
  ctx.beginPath();
  ctx.arc(margin + 32, rowY, compact ? 7 : 8, 0, Math.PI * 2);
  ctx.fillStyle = HAZARD_COLORS[slice.key];
  ctx.fill();
  drawText(ctx, {
    text: slice.key.toUpperCase(),
    x: margin + 50,
    y: rowY + 7,
    size: compact ? 19 : 22,
    weight: 600,
    family: 'mono',
    tracking: 1.2,
    color: YIF_COLORS.ink,
  });
  fillRoundRect(ctx, { x: barX, y: rowY - 8, width: barW, height: 16, radius: 8, fill: 'rgba(255, 255, 255, 0.1)' });
  fillRoundRect(ctx, {
    x: barX,
    y: rowY - 8,
    width: Math.max(16, (barW * slice.share) / 100),
    height: 16,
    radius: 8,
    fill: HAZARD_COLORS[slice.key],
  });
  drawText(ctx, {
    text: `${slice.share}%`,
    x: margin + panelWidth - 22,
    y: rowY + 8,
    size: compact ? 22 : 26,
    weight: 700,
    color: YIF_COLORS.ink,
    align: 'right',
  });
};

interface PanelRect {
  ctx: Ctx;
  model: ShareCardModel;
  x: number;
  y: number;
  width: number;
  height: number;
  compact: boolean;
}

/** Hazard mix panel with its three rows. */
const drawHazardPanel = ({ ctx, model, x, y, width, height, compact }: PanelRect): void => {
  paintPanelBox({ ctx, x, y, width, height, radius: compact ? 22 : 26 });
  paintPanelTitle({ ctx, text: 'HAZARD MIX', x: x + 26, y: y + (compact ? 31 : 37), compact });
  const geometry = { margin: x, panelWidth: width, rowsTop: y + (compact ? 55 : 60), rowGap: compact ? 29 : 34, compact };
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

/** Large grade letter in the best graded day panel. */
const paintGradeLetter = ({ ctx, graded, x, y, height, compact }: GradeValueOptions): void => {
  drawText(ctx, {
    text: graded.grade,
    x: x + (compact ? 22 : 26),
    y: y + height - (compact ? 18 : 22),
    size: compact ? 86 : 104,
    weight: 800,
    tracking: -4,
    color: YIF_COLORS.ink,
  });
};

/** Date and graded-count lines in the best graded day panel. */
const paintGradeFacts = ({ ctx, graded, x, y, height, compact }: GradeValueOptions): void => {
  const textX = x + (compact ? 132 : 148);
  drawText(ctx, {
    text: graded.date,
    x: textX,
    y: y + height - (compact ? 62 : 76),
    size: compact ? 25 : 29,
    weight: 700,
    color: YIF_COLORS.ink,
  });
  drawText(ctx, {
    text: `${graded.count} graded · ${graded.hazard}`,
    x: textX,
    y: y + height - (compact ? 30 : 38),
    size: compact ? 17.5 : 21,
    weight: 500,
    family: 'mono',
    color: YIF_COLORS.cardMuted,
  });
};

/** Grade letter plus facts for the best graded day panel. */
const paintGradeValue = (options: GradeValueOptions): void => {
  paintGradeLetter(options);
  paintGradeFacts(options);
};

/** Best graded day panel, or an empty state when nothing was graded. */
const drawGradePanel = ({ ctx, model, x, y, width, height, compact }: PanelRect): void => {
  paintPanelBox({ ctx, x, y, width, height, radius: compact ? 22 : 26 });
  paintPanelTitle({ ctx, text: model.graded ? 'BEST GRADED DAY' : 'GRADED FORECASTS', x: x + 26, y: y + (compact ? 31 : 37), compact });
  if (model.graded) {
    paintGradeValue({ ctx, graded: model.graded, x, y, height, compact });
    return;
  }
  drawText(ctx, { text: 'None graded yet', x: x + 26, y: y + height - 46, size: 32, weight: 700, color: YIF_COLORS.ink });
};

/** Hazard mix and graded day panels side by side. */
export const drawDensePanel = ({ ctx, model, width, top, compact }: BlockOptions): number => {
  const margin = cardMargin({ compact });
  const totalW = width - margin * 2;
  const panelH = compact ? 140 : 172;
  const gradeW = compact ? 326 : 348;
  const hazardsW = totalW - gradeW - 20;
  drawHazardPanel({ ctx, model, x: margin, y: top, width: hazardsW, height: panelH, compact });
  drawGradePanel({ ctx, model, x: margin + hazardsW + 20, y: top, width: gradeW, height: panelH, compact });
  return top + panelH;
};

interface MonthGeometry {
  chartX: number;
  columnW: number;
  baseline: number;
  max: number;
  maxBar: number;
  peakMonth: number | null;
  monthSize: number;
  monthOffset: number;
  countSize: number;
  countGap: number;
}

const COMPACT_MONTH_THEME = {
  radius: 22,
  titleOffset: 30,
  baselineInset: 24,
  monthSize: 14,
  monthOffset: 18,
  countSize: 16,
  countGap: 7,
  shortHeight: 144,
  tallHeight: 176,
  shortBar: 44,
  tallBar: 62,
};

const STORY_MONTH_THEME = {
  radius: 26,
  titleOffset: 38,
  baselineInset: 34,
  monthSize: 16,
  monthOffset: 24,
  countSize: 19,
  countGap: 10,
  shortHeight: 190,
  tallHeight: 206,
  shortBar: 66,
  tallBar: 82,
};

/** Size and spacing tokens for the months panel by format and height. */
const monthPanelTheme = ({ compact, tall }: { compact: boolean; tall: boolean }) => {
  const base = compact ? COMPACT_MONTH_THEME : STORY_MONTH_THEME;
  return {
    panelH: tall ? base.tallHeight : base.shortHeight,
    radius: base.radius,
    titleOffset: base.titleOffset,
    baselineInset: base.baselineInset,
    maxBar: tall ? base.tallBar : base.shortBar,
    monthSize: base.monthSize,
    monthOffset: base.monthOffset,
    countSize: base.countSize,
    countGap: base.countGap,
  };
};

/** Bar height for a month count, keeping empty months visible. */
const monthBarHeight = ({ count, max, maxBar }: { count: number; max: number; maxBar: number }): number =>
  count === 0 ? 4 : Math.max(8, (count / max) * maxBar);

/** Fill colour for a month bar, highlighting the peak month. */
const monthBarFill = ({ isPeak, count }: { isPeak: boolean; count: number }): string => {
  if (isPeak) return YIF_COLORS.cyan;
  return count === 0 ? 'rgba(255, 255, 255, 0.14)' : 'rgba(96, 165, 250, 0.72)';
};

/** Text colour for month labels and counts. */
const monthTextColor = ({ isPeak }: { isPeak: boolean }): string => (isPeak ? YIF_COLORS.ink : YIF_COLORS.cardMuted);

interface MonthBarOptions {
  ctx: Ctx;
  month: { month: number; count: number };
  index: number;
  geometry: MonthGeometry;
}

interface MonthCountOptions extends MonthBarOptions {
  x: number;
  barH: number;
  isPeak: boolean;
}

/** Count label above a non-empty month bar. */
const paintMonthCount = ({ ctx, month, x, barH, geometry, isPeak }: MonthCountOptions): void => {
  if (month.count === 0) return;
  drawText(ctx, {
    text: String(month.count),
    x: x + geometry.columnW / 2,
    y: geometry.baseline - barH - geometry.countGap,
    size: geometry.countSize,
    weight: 700,
    family: 'mono',
    color: monthTextColor({ isPeak }),
    align: 'center',
  });
};

/** Bar and month label for one month column. */
const paintMonthBar = ({ ctx, month, index, geometry }: MonthBarOptions): void => {
  const columnX = geometry.chartX + geometry.columnW * index;
  const barH = monthBarHeight({ count: month.count, max: geometry.max, maxBar: geometry.maxBar });
  const isPeak = month.month === geometry.peakMonth;
  fillRoundRect(ctx, {
    x: columnX + geometry.columnW * 0.16,
    y: geometry.baseline - barH,
    width: geometry.columnW * 0.68,
    height: barH,
    radius: 6,
    fill: monthBarFill({ isPeak, count: month.count }),
  });
  paintMonthCount({ ctx, month, index, geometry, x: columnX, barH, isPeak });
  drawText(ctx, {
    text: MONTH_SHORT[month.month].toUpperCase(),
    x: columnX + geometry.columnW / 2,
    y: geometry.baseline + geometry.monthOffset,
    size: geometry.monthSize,
    weight: 600,
    family: 'mono',
    tracking: 0.5,
    color: monthTextColor({ isPeak }),
    align: 'center',
  });
};

/** Twelve-month bar panel; returns the y below it. */
export const drawMonthsPanel = ({ ctx, model, width, top, compact, tall = false }: BlockOptions & { tall?: boolean }): number => {
  const margin = cardMargin({ compact });
  const panelW = width - margin * 2;
  const theme = monthPanelTheme({ compact, tall });
  paintPanelBox({ ctx, x: margin, y: top, width: panelW, height: theme.panelH, radius: theme.radius });
  paintPanelTitle({ ctx, text: 'FORECASTS BY MONTH', x: margin + 26, y: top + theme.titleOffset, compact });
  const geometry: MonthGeometry = {
    chartX: margin + 30,
    columnW: (panelW - 60) / 12,
    baseline: top + theme.panelH - theme.baselineInset,
    max: Math.max(1, ...model.months.map((month) => month.count)),
    maxBar: theme.maxBar,
    peakMonth: model.peakMonth,
    monthSize: theme.monthSize,
    monthOffset: theme.monthOffset,
    countSize: theme.countSize,
    countGap: theme.countGap,
  };
  model.months.forEach((month, index) => paintMonthBar({ ctx, month, index, geometry }));
  return top + theme.panelH;
};

/* -------------------------------- Footer -------------------------------- */

/** Divider, brand mark, and gfcweather.com line at the card foot. */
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
  const margin = cardMargin({ compact });
  const baseY = height - (compact ? 30 : 44);
  const dividerY = baseY - (compact ? 68 : 92);
  ctx.beginPath();
  ctx.moveTo(margin, dividerY);
  ctx.lineTo(width - margin, dividerY);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const markSize = compact ? 38 : 50;
  drawCloudMark(ctx, { left: margin, top: baseY - markSize + 6, width: markSize, color: YIF_COLORS.cyan });
  drawText(ctx, {
    text: GFC_BRAND.name,
    x: margin + markSize + 14,
    y: baseY - 2,
    size: compact ? 22 : 28,
    weight: 600,
    color: YIF_COLORS.inkSoft,
  });
  drawText(ctx, {
    text: GFC_BRAND.site,
    x: width - margin,
    y: baseY + 2,
    size: compact ? 32 : 44,
    weight: 700,
    tracking: -0.6,
    color: YIF_COLORS.ink,
    align: 'right',
  });
};
