/**
 * Deterministic 2D Canvas PNG renderer & exporter for the 2026 SHIFT Share Card.
 * Renders Story (1080x1920) and Post (1080x1350) posters with strict vertical bounds
 * so bottom panels never clip behind the gfcweather.com footer.
 */
import { MONTHS } from './fixtures';
import { drawTrajectoryMap, loadRealBoundaries, type ProjectedBoundaries } from './geoMap';
import { drawGfcCloudMarkOnCanvas } from './GfcCloudMark';
import { drawShiftWordmarkOnCanvas } from './ShiftWordmark';
import { formatDegreesPlain } from './titleRules';
import type {
  ForecasterTitleResult,
  RecapDerivedMetrics,
  ShareCardFormat,
  YearInForecastingData,
  YearRecapVoice,
} from './types';

export const SHARE_CARD_DIMENSIONS: Record<ShareCardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
};

export interface ShareCardRenderParams {
  format: ShareCardFormat;
  data: YearInForecastingData;
  metrics: RecapDerivedMetrics;
  titleResult: ForecasterTitleResult;
  voice: YearRecapVoice;
  boundaries: ProjectedBoundaries | null;
}

const INK = '#131417';
const INK_CARD = '#1D1F25';
const PAPER = '#F4EFE6';
const WHITE = '#FFFFFF';
const TEAL = '#0F766E';
const MINT = '#2DD4BF';
const VIOLET = '#6D28D9';
const LAVENDER = '#C4B5FD';
const MUTED = '#52525B';
const LIGHT = '#CBD5E1';
const BORDER = 'rgba(19,20,23,.16)';
const HAZARD_HEX = ['#16a34a', '#2563eb', '#8b5cf6'] as const;

/** Draws single-line canvas text at [posX, posY] with [fontSpec, color, align?, maxWidth?]. */
function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  pos: [number, number],
  style: [string, string, CanvasTextAlign?, number?],
): void {
  const [fontSpec, color, align, maxWidth] = style;
  const isMono = fontSpec.endsWith('m');
  const cleanSpec = isMono ? fontSpec.slice(0, -1) : fontSpec;
  ctx.font = `${cleanSpec}px ${isMono ? 'ui-monospace,Consolas,monospace' : 'Inter,system-ui,sans-serif'}`;
  ctx.fillStyle = color;
  ctx.textAlign = align ?? 'left';
  ctx.fillText(text, pos[0], pos[1], maxWidth);
}

/** Draws a rounded rectangle with fill and optional stroke. */
function drawBox(
  ctx: CanvasRenderingContext2D,
  rect: [number, number, number, number, number],
  fill: string,
  stroke?: string,
): void {
  ctx.beginPath();
  ctx.roundRect(rect[0], rect[1], rect[2], rect[3], rect[4]);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

/** Renders the upper obsidian plate, custom SHIFT wordmark, title, and 3-stat strip. */
function drawUpperPlate(
  ctx: CanvasRenderingContext2D,
  params: ShareCardRenderParams,
  seamY: number,
  isStory: boolean,
): void {
  const { data, titleResult, voice } = params;
  const padX = 72;
  const contentW = 936;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(1080, 0);
  ctx.lineTo(1080, seamY - 24);
  ctx.lineTo(0, seamY + 24);
  ctx.closePath();
  ctx.clip();

  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, 1080, seamY + 40);

  drawGfcCloudMarkOnCanvas(ctx, padX, 50, 66);
  for (const [label, pos, style] of [
    ['Graphical Forecast Creator', [156, 79], ['700 26', PAPER]],
    [`2026 · ${voice.toUpperCase()}`, [156, 111], ['700 19m', MINT]],
    ['FORECASTER TYPE', [padX, isStory ? 204 : 168], ['700 20m', MINT]],
    [titleResult.title, [padX, isStory ? 272 : 226], [`800 ${isStory ? 62 : 52}`, WHITE, 'left', contentW]],
    [titleResult.basisFact, [padX, isStory ? 330 : 274], ['500 23', LIGHT, 'left', contentW]],
  ] as ReadonlyArray<[string, [number, number], [string, string, CanvasTextAlign?, number?]]>) {
    drawText(ctx, label, pos, style);
  }
  drawShiftWordmarkOnCanvas(ctx, [760, 46, 248], [MINT, PAPER, 'rgba(196, 181, 253, 0.5)']);

  const stats: ReadonlyArray<[string, string, string]> = [
    [`${data.forecastsMade}`, 'FORECASTS', PAPER],
    [`${data.forecastDays}`, 'FORECAST DAYS', MINT],
    [`${data.longestStreakDays}d`, 'STREAK', LAVENDER],
  ];
  const statY = isStory ? 416 : 330;
  const statH = isStory ? 182 : 128;
  const statW = (contentW - 40) / 3;
  stats.forEach(([value, label, accent], idx) => {
    const statX = padX + idx * (statW + 20);
    drawBox(ctx, [statX, statY, statW, statH, 14], INK_CARD, 'rgba(244,239,230,.16)');
    ctx.fillStyle = accent;
    ctx.fillRect(statX + 20, statY + 14, statW - 40, 5);
    drawText(ctx, value, [statX + 22, statY + (isStory ? 102 : 76)], [`800 ${isStory ? 58 : 44}m`, accent]);
    drawText(ctx, label, [statX + 22, statY + (isStory ? 148 : 108)], ['700 18m', LIGHT]);
  });
  ctx.restore();

  for (const [offsetY, stroke, lineW] of [[0, MINT, 8], [10, VIOLET, 4]] as const) {
    ctx.lineWidth = lineW;
    ctx.strokeStyle = stroke;
    ctx.beginPath();
    ctx.moveTo(0, seamY + 24 + offsetY);
    ctx.lineTo(1080, seamY - 24 + offsetY);
    ctx.stroke();
  }
}

/** Draws the map trajectory or monthly histogram box in the lower plate. */
function drawMapOrHistogram(
  ctx: CanvasRenderingContext2D,
  params: ShareCardRenderParams,
  rect: [number, number, number, number],
): void {
  const [posX, posY, width, height] = rect;
  const { data, metrics, boundaries } = params;
  drawBox(ctx, [posX, posY, width, height, 18], WHITE, BORDER);

  if (data.monthlyCentres && data.monthlyCentres.length >= 2) {
    drawTrajectoryMap(ctx, { x: posX + 14, y: posY + 14, width: width - 28, height: height - 64 }, boundaries, data.monthlyCentres);
    const caption = metrics.latSpanDeg !== null
      ? `Moved ${formatDegreesPlain(metrics.latSpanDeg)} north (${metrics.latMin?.toFixed(1)}°N-${metrics.latMax?.toFixed(1)}°N)`
      : 'Focus trajectory';
    drawText(ctx, caption, [posX + 24, posY + height - 20], ['700 20', INK, 'left', width - 48]);
    return;
  }

  drawText(ctx, 'MONTHLY LOG', [posX + 28, posY + 42], ['700 20m', TEAL]);
  drawText(ctx, `${metrics.convectiveCount} of ${data.forecastsMade} in Mar-Jun`, [posX + 28, posY + 84], ['700 28', INK, 'left', width - 56]);

  const baseY = posY + height - 46;
  const maxM = Math.max(1, ...data.forecastsByMonth);
  const barW = (width - 216) / 12;
  data.forecastsByMonth.forEach((count, monthIdx) => {
    const barX = posX + 34 + monthIdx * (barW + 14);
    const barH = count > 0 ? Math.max(14, (count / maxM) * (height - 165)) : 4;
    const conv = monthIdx >= 2 && monthIdx <= 5;
    drawBox(ctx, [barX, baseY - barH, barW, barH, 4], conv ? TEAL : 'rgba(19,20,23,.22)');
    drawText(ctx, MONTHS[monthIdx][0], [barX + barW * 0.3, baseY + 26], ['700 18m', conv ? TEAL : MUTED]);
  });
}

/** Draws one standard labelled summary panel on the lower paper plate. */
function drawSummaryBox(
  ctx: CanvasRenderingContext2D,
  rect: [number, number, number, number],
  copyLines: [string, string, string, string?],
): void {
  const [posX, posY, width, height] = rect;
  const [eyebrow, headline, accent, subline] = copyLines;
  drawBox(ctx, [posX, posY, width, height, 16], WHITE, BORDER);
  drawText(ctx, eyebrow, [posX + 26, posY + 38], ['700 19m', accent, 'left', width - 52]);
  drawText(ctx, headline, [posX + 26, posY + 88], ['800 31', INK, 'left', width - 52]);
  if (subline) {
    drawText(ctx, subline, [posX + 26, posY + 126], ['600 20', MUTED, 'left', width - 52]);
  }
}

/** Draws the proportional hazard mix bar panel. */
function drawHazardPanel(
  ctx: CanvasRenderingContext2D,
  hazardMix: Record<'hail' | 'wind' | 'tornado', number>,
  rect: [number, number, number, number],
): void {
  const [posX, posY, width, height] = rect;
  drawBox(ctx, [posX, posY, width, height, 16], WHITE, BORDER);
  drawText(ctx, 'HAZARD MIX', [posX + 26, posY + 38], ['700 19m', INK]);

  const barX = posX + 26;
  const barY = posY + 56;
  const barW = width - 52;
  const hazards = ['hail', 'wind', 'tornado'] as const;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, 28, 7);
  ctx.clip();
  let cursorX = barX;
  hazards.forEach((hazard, idx) => {
    const segW = (hazardMix[hazard] / 100) * barW;
    ctx.fillStyle = HAZARD_HEX[idx];
    ctx.fillRect(cursorX, barY, segW + 1, 28);
    cursorX += segW;
  });
  ctx.restore();

  hazards.forEach((hazard, idx) => {
    drawText(ctx, `${hazard.toUpperCase()} ${hazardMix[hazard]}%`, [barX + idx * 240, posY + height - 26], ['700 22m', HAZARD_HEX[idx]]);
  });
}

/** Renders the complete 2026 SHIFT Share Card at exact Story (1080x1920) or Post (1080x1350) pixels. */
export function renderShareCardToCanvas(canvas: HTMLCanvasElement, params: ShareCardRenderParams): void {
  const { width, height } = SHARE_CARD_DIMENSIONS[params.format];
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { data, metrics } = params;
  const isStory = params.format === 'story';
  const seamY = isStory ? 720 : 510;
  const padX = 72;
  const contentW = 936;
  const footerY = height - 88;

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(19,20,23,.08)';
  for (let gridX = 24; gridX < width; gridX += 28) {
    for (let gridY = seamY + 14; gridY < footerY - 12; gridY += 28) ctx.fillRect(gridX, gridY, 2, 2);
  }
  drawUpperPlate(ctx, params, seamY, isStory);
  const mapY = isStory ? 770 : 556;
  const mapH = isStory ? 445 : 285;
  drawMapOrHistogram(ctx, params, [padX, mapY, contentW, mapH]);

  const seasonHeadline = metrics.isSmallSample ? `${metrics.convectiveCount} of ${data.forecastsMade}` : `${metrics.convectiveCount} forecasts (${metrics.convectiveSharePct}%)`;
  const bestDay = data.gradedCount > 0 ? data.bestGradedDay : null;

  if (isStory) {
    let cursorY = mapY + mapH + 28;
    drawSummaryBox(ctx, [padX, cursorY, contentW, 152], ['MAR-JUN SEASON', seasonHeadline, TEAL, `Peak: ${MONTHS[metrics.peakMonthIndex]} (${metrics.peakMonthCount})`]);
    cursorY += 180;
    if (data.hazardMix && !metrics.isSmallSample) {
      drawHazardPanel(ctx, data.hazardMix, [padX, cursorY, contentW, 172]);
      cursorY += 200;
    }
    if (bestDay) drawSummaryBox(ctx, [padX, cursorY, contentW, 164], [`${data.gradedCount} GRADED`, `Best Day: ${bestDay.monthLabel} ${bestDay.day} (${bestDay.letterGrade}, ${bestDay.hazard})`, VIOLET, 'Missing grades never count as zero.']);
  } else {
    const rowY = mapY + mapH + 24;
    if (bestDay) {
      const halfW = (contentW - 20) / 2;
      drawSummaryBox(ctx, [padX, rowY, halfW, 164], ['MAR-JUN SEASON', seasonHeadline, TEAL]);
      drawSummaryBox(ctx, [padX + halfW + 20, rowY, halfW, 164], [`${data.gradedCount} GRADED`, `${bestDay.monthLabel} ${bestDay.day} · ${bestDay.letterGrade}`, VIOLET, `Best day (${bestDay.hazard})`]);
    } else {
      drawSummaryBox(ctx, [padX, rowY, contentW, 156], ['MAR-JUN SEASON', seasonHeadline, TEAL, 'Unbacked averages omitted.']);
    }
    if (data.hazardMix && !metrics.isSmallSample) drawHazardPanel(ctx, data.hazardMix, [padX, rowY + 188, contentW, 154]);
  }

  ctx.fillStyle = INK;
  ctx.fillRect(0, footerY, width, 88);
  ctx.fillStyle = TEAL;
  ctx.fillRect(0, footerY, width, 4);

  drawGfcCloudMarkOnCanvas(ctx, padX, footerY + 21, 46);
  drawText(ctx, 'gfcweather.com', [136, footerY + 54], ['700 28m', PAPER]);
  drawText(ctx, 'YEAR IN FORECASTING 2026', [width - padX, footerY + 52], ['600 20m', LIGHT, 'right']);
}

/** Exports the Share Card immediately as a PNG download without waiting for animations. */
export async function exportShareCardPng(params: Omit<ShareCardRenderParams, 'boundaries'>): Promise<void> {
  const boundaries = await loadRealBoundaries().catch(() => null);
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const canvas = document.createElement('canvas');
  renderShareCardToCanvas(canvas, { ...params, boundaries });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  const downloadUrl = blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = `gfc-yif-2026-${params.data.datasetKey}-${params.format}.png`;
  link.click();
  if (blob) URL.revokeObjectURL(downloadUrl);
}
