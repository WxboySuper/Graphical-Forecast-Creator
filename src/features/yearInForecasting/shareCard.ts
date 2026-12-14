/**
 * Share card renderer and PNG export.
 *
 * The card is drawn directly on a 2D canvas at its final pixel size (story 1080x1920,
 * post 1080x1350). The on-screen preview and the downloaded PNG come from the same draw
 * function, and export draws synchronously from the current model, so it never waits on a
 * scene animation. The map tiles use the same vendored boundaries and projection as the
 * stage. No forecast names or locations appear anywhere on the card.
 */
import {
  CLOUD_MARK_PATH,
  CLOUD_MARK_STROKE_WIDTH,
  CLOUD_MARK_VIEWBOX,
  GFC_BRAND,
  HAZARD_COLORS,
  YIF_COLORS,
} from './brand';
import type { CardFormat } from './copy';
import type { FocusStop, HazardSlice, ShiftSummary } from './derive';
import type { YearInForecastingData } from './fixtures';
import { formatMiles, monthName, monthShort, plural } from './format';
import { worldFromLonLat, type BaseMapPaths } from './mapProjection';
import type { DerivedYear } from './model';

export const CARD_SIZES: Record<CardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
};

export interface ShareCardModel {
  year: number;
  title: string;
  basis: string;
  blurb: string;
  stats: Array<{ value: number; label: string }>;
  shift: ShiftSummary | null;
  stops: FocusStop[];
  hazards: HazardSlice[] | null;
  graded: { date: string; grade: string; hazard: string; count: number } | null;
  months: Array<{ month: number; count: number }>;
  peakMonth: number | null;
  activeMonths: number;
  deficitLine: string | null;
}

export const buildShareCardModel = (
  data: YearInForecastingData,
  derived: DerivedYear,
): ShareCardModel => {
  const shift = derived.shift;
  const hazards = derived.hazards;
  const day = data.bestGradedDay;
  const top = hazards?.[0];
  const blurb = shift
    ? `Focus moved about ${formatMiles(shift.miles)} miles between the ${monthName(shift.from.month)} and ${monthName(shift.to.month)} centres, then came back within ${formatMiles(shift.closingMiles)} miles.`
    : `${plural(data.forecastCount, 'forecast')} across ${plural(derived.activeMonths, 'month')}. A record just getting started.`;
  return {
    year: data.year,
    title: derived.type.title,
    basis: derived.type.basis,
    blurb,
    stats: [
      { value: data.forecastCount, label: 'Forecasts' },
      { value: data.forecastDays, label: 'Forecast days' },
      { value: data.longestStreakDays, label: 'Longest streak' },
    ],
    shift,
    stops: derived.stops,
    hazards,
    graded: day
      ? {
          date: `${monthName(day.month)} ${day.day}`,
          grade: day.grade,
          hazard: day.hazard,
          count: data.gradedForecasts,
        }
      : null,
    months: data.months.map((month) => ({ month: month.month, count: month.forecasts })),
    peakMonth: derived.peak?.peak.month ?? null,
    activeMonths: derived.activeMonths,
    deficitLine: top
      ? null
      : 'No hazard mix or graded days are recorded for this year yet. A missing grade is not zero.',
  };
};

const DISPLAY = '"Bricolage Grotesque", system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO = '"IBM Plex Mono", ui-monospace, Consolas, monospace';

type Ctx = CanvasRenderingContext2D;

interface TextOptions {
  size: number;
  weight?: number;
  family?: 'display' | 'mono';
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  tracking?: number;
}

const applyText = (ctx: Ctx, options: TextOptions): void => {
  const family = options.family === 'mono' ? MONO : DISPLAY;
  ctx.font = `${options.weight ?? 500} ${options.size}px ${family}`;
  ctx.fillStyle = options.color ?? YIF_COLORS.ink;
  ctx.textAlign = options.align ?? 'left';
  ctx.textBaseline = options.baseline ?? 'alphabetic';
  ctx.letterSpacing = `${options.tracking ?? 0}px`;
};

const drawText = (ctx: Ctx, text: string, x: number, y: number, options: TextOptions): void => {
  applyText(ctx, options);
  ctx.fillText(text, x, y);
};

const measure = (ctx: Ctx, text: string, options: TextOptions): number => {
  applyText(ctx, options);
  return ctx.measureText(text).width;
};

const wrapLines = (ctx: Ctx, text: string, maxWidth: number, options: TextOptions): string[] => {
  applyText(ctx, options);
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || current === '') {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
};

interface FittedTitle {
  size: number;
  lines: string[];
}

/** Largest font size where the title wraps into at most `maxLines` lines inside `maxWidth`. */
const fitTitle = (
  ctx: Ctx,
  text: string,
  maxWidth: number,
  maxLines: number,
  maxSize: number,
  minSize: number,
): FittedTitle => {
  let best: FittedTitle = { size: minSize, lines: [text] };
  for (let size = maxSize; size >= minSize; size -= 2) {
    const options: TextOptions = { size, weight: 800, tracking: -size * 0.028 };
    const lines = wrapLines(ctx, text, maxWidth, options);
    applyText(ctx, options);
    const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
    best = { size, lines };
    if (lines.length <= maxLines && widest <= maxWidth) {
      return best;
    }
  }
  return best;
};

/** Draws a wrapped paragraph and returns the y position just below the last line. */
const drawParagraph = (
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  options: TextOptions,
  align: CanvasTextAlign = 'left',
): number => {
  const optionsWithAlign = { ...options, align };
  const lines = wrapLines(ctx, text, maxWidth, optionsWithAlign);
  applyText(ctx, optionsWithAlign);
  lines.forEach((line, index) => {
    ctx.fillText(line, x, y + index * lineHeight);
  });
  return y + lines.length * lineHeight;
};

const drawCloudMark = (ctx: Ctx, left: number, top: number, width: number, color: string): void => {
  const scale = width / CLOUD_MARK_VIEWBOX.width;
  ctx.save();
  ctx.translate(left - CLOUD_MARK_VIEWBOX.x * scale, top - CLOUD_MARK_VIEWBOX.y * scale);
  ctx.scale(scale, scale);
  ctx.lineWidth = CLOUD_MARK_STROKE_WIDTH;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(CLOUD_MARK_PATH));
  ctx.restore();
};

const fillRoundRect = (
  ctx: Ctx,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string | CanvasGradient,
  stroke?: string,
  strokeWidth = 1.5,
): void => {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = strokeWidth;
    ctx.stroke();
  }
};

const paintBackground = (ctx: Ctx, width: number, height: number): void => {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = YIF_COLORS.bg;
  ctx.fillRect(0, 0, width, height);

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

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += 90) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += 90) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
    ctx.stroke();
  }

  // A faint giant cloud outline in the corner grounds the card in the GFC mark.
  ctx.save();
  ctx.globalAlpha = 0.06;
  drawCloudMark(ctx, width - 400, height * 0.32, 520, '#7dd3fc');
  ctx.restore();
};

interface TileOptions {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  centre: { lat: number; lon: number };
  zoom: number;
  focusMonth: number;
  map: BaseMapPaths | null;
  stops: FocusStop[];
  label: string;
  sublabel: string;
}

const drawMapTile = (ctx: Ctx, options: TileOptions): void => {
  const { x, y, width, height, radius, centre, zoom, focusMonth, map, stops, label, sublabel } = options;

  // Soft drop shading under the tile.
  ctx.save();
  ctx.shadowColor = 'rgba(2, 8, 16, 0.65)';
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 20;
  fillRoundRect(ctx, x, y, width, height, radius, '#0d2238');
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.clip();

  const base = ctx.createLinearGradient(x, y, x + width, y + height);
  base.addColorStop(0, '#12304c');
  base.addColorStop(1, '#0a1c30');
  ctx.fillStyle = base;
  ctx.fillRect(x, y, width, height);

  const glow = ctx.createRadialGradient(x + width / 2, y + height / 2, 0, x + width / 2, y + height / 2, width * 0.62);
  glow.addColorStop(0, 'rgba(64, 144, 206, 0.44)');
  glow.addColorStop(1, 'rgba(64, 144, 206, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, width, height);

  const camera = worldFromLonLat(centre.lon, centre.lat);
  const scale = (width / 1000) * zoom;
  const originX = x + width / 2 - camera.x * scale;
  const originY = y + height / 2 - camera.y * scale;

  if (map) {
    ctx.save();
    ctx.translate(originX, originY);
    ctx.scale(scale, scale);
    ctx.lineJoin = 'round';
    const countries = new Path2D(map.countries);
    ctx.fillStyle = YIF_COLORS.land;
    ctx.fill(countries);
    if (map.lakes) {
      ctx.fillStyle = YIF_COLORS.lake;
      ctx.fill(new Path2D(map.lakes));
    }
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.24)';
    ctx.lineWidth = 1.3 / scale;
    ctx.stroke(countries);
    ctx.strokeStyle = 'rgba(153, 204, 255, 0.42)';
    ctx.lineWidth = 1.5 / scale;
    ctx.stroke(new Path2D(map.states));
    ctx.restore();
  }

  const project = (lon: number, lat: number) => {
    const point = worldFromLonLat(lon, lat);
    return {
      x: x + width / 2 + (point.x - camera.x) * scale,
      y: y + height / 2 + (point.y - camera.y) * scale,
    };
  };

  if (stops.length >= 2) {
    ctx.beginPath();
    stops.forEach((stop, index) => {
      const point = project(stop.lon, stop.lat);
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.62)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  stops.forEach((stop) => {
    const point = project(stop.lon, stop.lat);
    if (stop.month === focusMonth) {
      ctx.beginPath();
      ctx.arc(point.x, point.y, 19, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(125, 211, 252, 0.2)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(point.x, point.y, 10, 0, Math.PI * 2);
      ctx.fillStyle = YIF_COLORS.ink;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(point.x, point.y, 16, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(238, 243, 245, 0.75)';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(238, 243, 245, 0.62)';
      ctx.fill();
    }
  });

  // Corner label pill.
  const pillOptions: TextOptions = { size: 24, weight: 600, family: 'mono', tracking: 2 };
  const labelText = `${label} · ${sublabel}`;
  const labelWidth = measure(ctx, labelText, pillOptions) + 36;
  fillRoundRect(ctx, x + 20, y + 20, labelWidth, 46, 23, 'rgba(5, 15, 26, 0.78)', 'rgba(125, 211, 252, 0.34)');
  drawText(ctx, labelText, x + 38, y + 51, { ...pillOptions, color: YIF_COLORS.ink });

  ctx.restore();

  ctx.beginPath();
  ctx.roundRect(x + 1, y + 1, width - 2, height - 2, radius - 1);
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.4)';
  ctx.lineWidth = 2;
  ctx.stroke();
};

const CARD_MARGIN = (compact: boolean): number => (compact ? 60 : 72);

const drawHeader = (ctx: Ctx, model: ShareCardModel, width: number, top: number, compact: boolean): void => {
  const margin = CARD_MARGIN(compact);
  const tile = compact ? 64 : 84;
  fillRoundRect(ctx, margin, top, tile, tile, tile * 0.28, 'rgba(125, 211, 252, 0.1)', 'rgba(125, 211, 252, 0.28)', 2);
  drawCloudMark(ctx, margin + tile * 0.19, top + tile * 0.2, tile * 0.62, YIF_COLORS.ink);
  drawText(ctx, GFC_BRAND.name, margin + tile + 20, top + tile * 0.46, {
    size: compact ? 27 : 34,
    weight: 700,
    color: YIF_COLORS.ink,
  });
  drawText(ctx, `YEAR IN FORECASTING · ${model.year}`, margin + tile + 20, top + tile * 0.86, {
    size: compact ? 17 : 21,
    weight: 600,
    family: 'mono',
    tracking: compact ? 3 : 3.5,
    color: YIF_COLORS.cyan,
  });
  // Right-side mark
  drawText(ctx, `GFC ${model.year}`, width - margin, top + tile * 0.66, {
    size: compact ? 20 : 24,
    weight: 600,
    family: 'mono',
    tracking: 3,
    color: YIF_COLORS.inkSoft,
    align: 'right',
  });
};

const drawTitleBlock = (
  ctx: Ctx,
  model: ShareCardModel,
  width: number,
  top: number,
  compact: boolean,
): number => {
  const margin = CARD_MARGIN(compact);
  const maxWidth = width - margin * 2;
  drawText(ctx, 'YOUR FORECASTER TYPE', margin, top + (compact ? 24 : 32), {
    size: compact ? 21 : 27,
    weight: 600,
    family: 'mono',
    tracking: compact ? 5 : 6,
    color: YIF_COLORS.cyan,
  });

  const fitted = fitTitle(ctx, model.title, maxWidth, 2, compact ? 108 : 148, compact ? 66 : 76);
  const lineHeight = fitted.size * 1.02;
  let cursorY = top + (compact ? 54 : 68) + fitted.size * 0.86;
  const gradient = ctx.createLinearGradient(0, cursorY - fitted.size, 0, cursorY + lineHeight * (fitted.lines.length - 1) + fitted.size * 0.3);
  gradient.addColorStop(0, '#ffffff');
  gradient.addColorStop(1, '#a9dcf5');
  applyText(ctx, { size: fitted.size, weight: 800, tracking: -fitted.size * 0.028 });
  ctx.fillStyle = gradient;
  fitted.lines.forEach((line) => {
    ctx.fillText(line, margin, cursorY);
    cursorY += lineHeight;
  });
  cursorY += compact ? -4 : -8;

  const basisSize = compact ? 26 : 32;
  return drawParagraph(
    ctx,
    model.basis,
    margin,
    cursorY + (compact ? 14 : 18),
    maxWidth - 30,
    basisSize * 1.32,
    { size: basisSize, weight: 500, color: YIF_COLORS.cardMuted },
  );
};

const drawShiftVisual = (
  ctx: Ctx,
  model: ShareCardModel,
  width: number,
  top: number,
  compact: boolean,
  map: BaseMapPaths | null,
): number => {
  const shift = model.shift;
  const margin = CARD_MARGIN(compact);
  if (!shift) {
    // Sparse layout: one calm map panel plus a summary line, no invented centres.
    const panelX = margin;
    const panelY = top;
    const panelW = width - margin * 2;
    const panelH = compact ? 250 : 350;
    drawMapTile(ctx, {
      x: panelX,
      y: panelY,
      width: panelW,
      height: panelH,
      radius: compact ? 24 : 30,
      centre: { lat: 38, lon: -96 },
      zoom: compact ? 2.2 : 2.35,
      focusMonth: -1,
      map,
      stops: [],
      label: 'THE MAP',
      sublabel: 'STILL WIDE OPEN',
    });
    drawText(ctx, model.blurb, panelX, panelY + panelH + (compact ? 38 : 54), {
      size: compact ? 25 : 31,
      weight: 500,
      color: YIF_COLORS.cardMuted,
    });
    return panelY + panelH + (compact ? 52 : 70);
  }

  const tileW = compact ? 396 : 500;
  const tileH = Math.round(tileW * (360 / 560));
  const bottomX = compact ? 72 : 82;
  const bottomY = top + (compact ? 112 : 164);
  const topX = width - (compact ? 68 : 88) - tileW;
  const topY = top + (compact ? 10 : 18);

  drawMapTile(ctx, {
    x: bottomX,
    y: bottomY,
    width: tileW,
    height: tileH,
    radius: 30,
    centre: { lat: shift.from.lat, lon: shift.from.lon },
    zoom: 4.1,
    focusMonth: shift.from.month,
    map,
    stops: model.stops,
    label: monthShort(shift.from.month).toUpperCase(),
    sublabel: `${formatDegreesLat(shift.from.lat)} CENTRE`,
  });

  drawMapTile(ctx, {
    x: topX,
    y: topY,
    width: tileW,
    height: tileH,
    radius: 30,
    centre: { lat: shift.to.lat, lon: shift.to.lon },
    zoom: 4.1,
    focusMonth: shift.to.month,
    map,
    stops: model.stops,
    label: monthShort(shift.to.month).toUpperCase(),
    sublabel: `${formatDegreesLat(shift.to.lat)} CENTRE`,
  });

  const fromPoint = { x: bottomX + tileW / 2, y: bottomY + tileH / 2 };
  const toPoint = { x: topX + tileW / 2, y: topY + tileH / 2 };

  // Dashed measuring line between the two focus centres.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(fromPoint.x, fromPoint.y);
  ctx.lineTo(toPoint.x, toPoint.y);
  ctx.strokeStyle = 'rgba(238, 243, 245, 0.92)';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 10]);
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  for (const point of [fromPoint, toPoint]) {
    ctx.beginPath();
    ctx.arc(point.x, point.y, 10, 0, Math.PI * 2);
    ctx.fillStyle = YIF_COLORS.ink;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(point.x, point.y, 17, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(238, 243, 245, 0.75)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Connector pill sits just below the midpoint, clear of the tiles' labels.
  const midX = (fromPoint.x + toPoint.x) / 2;
  const midY = (fromPoint.y + toPoint.y) / 2;
  const pillOptions: TextOptions = {
    size: compact ? 21 : 27,
    weight: 600,
    family: 'mono',
    tracking: 0.3,
    color: YIF_COLORS.ink,
  };
  const label = `≈ ${formatMiles(shift.miles)} mi apart`;
  const pillW = measure(ctx, label, pillOptions) + (compact ? 36 : 44);
  const pillH = compact ? 46 : 58;
  const pillX = midX - pillW / 2;
  const pillY = midY + (compact ? 22 : 30);
  fillRoundRect(ctx, pillX, pillY, pillW, pillH, pillH / 2, 'rgba(8, 21, 34, 0.94)', 'rgba(125, 211, 252, 0.55)', 2);
  drawText(ctx, label, pillX + pillW / 2, pillY + pillH / 2 + 1, {
    ...pillOptions,
    align: 'center',
    baseline: 'middle',
  });

  const bottomEdge = bottomY + tileH;
  return bottomEdge + (compact ? 24 : 32);
};

const formatDegreesLat = (lat: number): string => `${Number(lat.toFixed(1))}°${lat >= 0 ? 'N' : 'S'}`;

const drawStatsBand = (
  ctx: Ctx,
  model: ShareCardModel,
  width: number,
  top: number,
  compact: boolean,
): number => {
  const margin = CARD_MARGIN(compact);
  const usable = width - margin * 2;
  const columnWidth = usable / model.stats.length;
  const numberSize = compact ? 62 : 88;
  const labelSize = compact ? 18 : 22;
  const bandHeight = compact ? 104 : 134;
  const numberBaseline = top + numberSize * 0.86;

  model.stats.forEach((stat, index) => {
    const x = margin + columnWidth * index;
    if (index > 0) {
      ctx.beginPath();
      ctx.moveTo(x - 14, top + 8);
      ctx.lineTo(x - 14, top + bandHeight - 14);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    drawText(ctx, String(stat.value), x, numberBaseline, {
      size: numberSize,
      weight: 800,
      tracking: -numberSize * 0.03,
      color: YIF_COLORS.ink,
    });
    drawText(ctx, stat.label.toUpperCase(), x, numberBaseline + (compact ? 34 : 42), {
      size: labelSize,
      weight: 600,
      family: 'mono',
      tracking: compact ? 2 : 2.5,
      color: YIF_COLORS.cyan,
    });
  });
  return top + bandHeight;
};

const drawDensePanel = (
  ctx: Ctx,
  model: ShareCardModel,
  width: number,
  top: number,
  compact: boolean,
): number => {
  const margin = CARD_MARGIN(compact);
  const totalW = width - margin * 2;
  const panelH = compact ? 140 : 172;
  const gradeW = compact ? 326 : 348;
  const hazardsW = totalW - gradeW - 20;
  const radius = compact ? 22 : 26;

  fillRoundRect(ctx, margin, top, hazardsW, panelH, radius, 'rgba(14, 32, 51, 0.78)', 'rgba(125, 211, 252, 0.2)', 1.5);
  drawText(ctx, 'HAZARD MIX', margin + 26, top + (compact ? 31 : 37), {
    size: compact ? 17 : 20,
    weight: 600,
    family: 'mono',
    tracking: 3,
    color: YIF_COLORS.cyan,
  });

  const hazards = model.hazards ?? [];
  const labelSize = compact ? 19 : 22;
  const valueSize = compact ? 22 : 26;
  const rowsTop = top + (compact ? 55 : 60);
  const rowGap = compact ? 29 : 34;
  const labelX = margin + 50;
  const barX = margin + (compact ? 160 : 176);
  const barW = hazardsW - (compact ? 160 : 176) - (compact ? 84 : 90);

  hazards.forEach((slice, index) => {
    const y = rowsTop + index * rowGap;
    ctx.beginPath();
    ctx.arc(margin + 32, y, compact ? 7 : 8, 0, Math.PI * 2);
    ctx.fillStyle = HAZARD_COLORS[slice.key];
    ctx.fill();
    drawText(ctx, slice.key.toUpperCase(), labelX, y + 7, {
      size: labelSize,
      weight: 600,
      family: 'mono',
      tracking: 1.2,
      color: YIF_COLORS.ink,
    });
    fillRoundRect(ctx, barX, y - 8, barW, 16, 8, 'rgba(255, 255, 255, 0.1)');
    fillRoundRect(ctx, barX, y - 8, Math.max(16, (barW * slice.share) / 100), 16, 8, HAZARD_COLORS[slice.key]);
    drawText(ctx, `${slice.share}%`, margin + hazardsW - 22, y + 8, {
      size: valueSize,
      weight: 700,
      color: YIF_COLORS.ink,
      align: 'right',
    });
  });

  const gradeX = margin + hazardsW + 20;
  fillRoundRect(ctx, gradeX, top, gradeW, panelH, radius, 'rgba(14, 32, 51, 0.78)', 'rgba(125, 211, 252, 0.2)', 1.5);
  drawText(ctx, model.graded ? 'BEST GRADED DAY' : 'GRADED FORECASTS', gradeX + 26, top + (compact ? 31 : 37), {
    size: compact ? 17 : 20,
    weight: 600,
    family: 'mono',
    tracking: 3,
    color: YIF_COLORS.cyan,
  });
  if (model.graded) {
    drawText(ctx, model.graded.grade, gradeX + (compact ? 22 : 26), top + panelH - (compact ? 18 : 22), {
      size: compact ? 86 : 104,
      weight: 800,
      tracking: -4,
      color: YIF_COLORS.ink,
    });
    drawText(ctx, model.graded.date, gradeX + (compact ? 132 : 148), top + panelH - (compact ? 62 : 76), {
      size: compact ? 25 : 29,
      weight: 700,
      color: YIF_COLORS.ink,
    });
    drawText(ctx, `${model.graded.count} graded · ${model.graded.hazard}`, gradeX + (compact ? 132 : 148), top + panelH - (compact ? 30 : 38), {
      size: compact ? 17.5 : 21,
      weight: 500,
      family: 'mono',
      color: YIF_COLORS.cardMuted,
    });
  } else {
    drawText(ctx, 'None graded yet', gradeX + 26, top + panelH - 46, {
      size: 32,
      weight: 700,
      color: YIF_COLORS.ink,
    });
  }
  return top + panelH;
};

const drawMonthsPanel = (
  ctx: Ctx,
  model: ShareCardModel,
  width: number,
  top: number,
  compact: boolean,
  tall = false,
): number => {
  const margin = CARD_MARGIN(compact);
  const panelW = width - margin * 2;
  const panelH = compact ? (tall ? 176 : 144) : tall ? 206 : 190;
  const radius = compact ? 22 : 26;
  fillRoundRect(ctx, margin, top, panelW, panelH, radius, 'rgba(14, 32, 51, 0.78)', 'rgba(125, 211, 252, 0.2)', 1.5);
  drawText(ctx, 'FORECASTS BY MONTH', margin + 26, top + (compact ? 30 : 38), {
    size: compact ? 17 : 20,
    weight: 600,
    family: 'mono',
    tracking: 3,
    color: YIF_COLORS.cyan,
  });
  const max = Math.max(1, ...model.months.map((month) => month.count));
  const chartX = margin + 30;
  const chartW = panelW - 60;
  const columnW = chartW / 12;
  const monthSize = compact ? 14 : 16;
  const baseline = top + panelH - (compact ? 24 : 34);
  const maxBar = compact ? (tall ? 62 : 44) : tall ? 82 : 66;
  model.months.forEach((month, index) => {
    const x = chartX + columnW * index;
    const barH = month.count === 0 ? 4 : Math.max(8, (month.count / max) * maxBar);
    const isPeak = month.month === model.peakMonth;
    fillRoundRect(ctx, x + columnW * 0.16, baseline - barH, columnW * 0.68, barH, 6, isPeak ? YIF_COLORS.cyan : month.count === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(96, 165, 250, 0.72)');
    if (month.count > 0) {
      drawText(ctx, String(month.count), x + columnW / 2, baseline - barH - (compact ? 7 : 10), {
        size: compact ? 16 : 19,
        weight: 700,
        family: 'mono',
        color: isPeak ? YIF_COLORS.ink : YIF_COLORS.cardMuted,
        align: 'center',
      });
    }
    drawText(ctx, monthShort(month.month).toUpperCase(), x + columnW / 2, baseline + (compact ? 18 : 24), {
      size: monthSize,
      weight: 600,
      family: 'mono',
      tracking: 0.5,
      color: isPeak ? YIF_COLORS.ink : YIF_COLORS.cardMuted,
      align: 'center',
    });
  });
  return top + panelH;
};

const drawFooter = (ctx: Ctx, width: number, height: number, compact: boolean): void => {
  const margin = CARD_MARGIN(compact);
  const baseY = height - (compact ? 30 : 44);
  const dividerY = baseY - (compact ? 68 : 92);
  ctx.beginPath();
  ctx.moveTo(margin, dividerY);
  ctx.lineTo(width - margin, dividerY);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const markSize = compact ? 38 : 50;
  drawCloudMark(ctx, margin, baseY - markSize + 6, markSize, YIF_COLORS.cyan);
  drawText(ctx, GFC_BRAND.name, margin + markSize + 14, baseY - 2, {
    size: compact ? 22 : 28,
    weight: 600,
    color: YIF_COLORS.inkSoft,
  });
  drawText(ctx, GFC_BRAND.site, width - margin, baseY + 2, {
    size: compact ? 32 : 44,
    weight: 700,
    tracking: -0.6,
    color: YIF_COLORS.ink,
    align: 'right',
  });
};

/** Draws the full share card into a 2D context sized to the canvas. */
export const drawShareCard = (
  ctx: Ctx,
  model: ShareCardModel,
  format: CardFormat,
  map: BaseMapPaths | null,
): void => {
  const { width, height } = CARD_SIZES[format];
  const compact = format === 'post';
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  paintBackground(ctx, width, height);

  const margin = CARD_MARGIN(compact);
  const drawSparseNote = (top: number): void => {
    if (!model.deficitLine) return;
    const noteSize = compact ? 21 : 26;
    drawParagraph(ctx, model.deficitLine, margin, top, width - margin * 2 - 20, noteSize * 1.35, {
      size: noteSize,
      weight: 500,
      color: YIF_COLORS.cardMuted,
    });
  };

  if (compact) {
    drawHeader(ctx, model, width, 44, true);
    let y = drawTitleBlock(ctx, model, width, 124, true);
    y = drawShiftVisual(ctx, model, width, y + 14, true, map);
    y = drawStatsBand(ctx, model, width, y + 12, true);
    if (model.hazards) {
      drawDensePanel(ctx, model, width, y + 10, true);
    } else {
      const end = drawMonthsPanel(ctx, model, width, y + 10, true, true);
      drawSparseNote(end + 34);
    }
    drawFooter(ctx, width, height, true);
  } else {
    drawHeader(ctx, model, width, 80, false);
    let y = drawTitleBlock(ctx, model, width, 228, false);
    y = drawShiftVisual(ctx, model, width, y + 26, false, map);
    y = drawStatsBand(ctx, model, width, y + 14, false);
    if (model.hazards) {
      drawDensePanel(ctx, model, width, y + 16, false);
    } else {
      const end = drawMonthsPanel(ctx, model, width, y + 16, false, true);
      drawSparseNote(end + 44);
    }
    drawFooter(ctx, width, height, false);
  }
  ctx.restore();
};

/** Resizes the canvas to the format's pixel size and draws the card. */
export const renderShareCardToCanvas = (
  canvas: HTMLCanvasElement,
  model: ShareCardModel,
  format: CardFormat,
  map: BaseMapPaths | null,
): boolean => {
  const { width, height } = CARD_SIZES[format];
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  drawShareCard(ctx, model, format, map);
  return true;
};

/** File name used by the download button. */
export const shareCardFileName = (format: CardFormat, year: number): string =>
  `gfc-${year}-year-in-forecasting-${format}.png`;

/** Renders the current model to an offscreen canvas and resolves a PNG blob. Never waits on animation. */
export const exportShareCardPng = (
  model: ShareCardModel,
  format: CardFormat,
  map: BaseMapPaths | null,
): Promise<Blob | null> => {
  const canvas = document.createElement('canvas');
  if (!renderShareCardToCanvas(canvas, model, format, map)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
};

/** Human description for the card preview canvas. */
export const describeCardModel = (model: ShareCardModel): string =>
  `${model.title}. ${model.blurb}`;
