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

const C = ['#131417', '#1D1F25', '#F4EFE6', '#FFF', '#0F766E', '#2DD4BF', '#6D28D9', '#C4B5FD', '#52525B', '#CBD5E1', 'rgba(19,20,23,.16)'] as const;
const HAZ = [['hail', '#16a34a'], ['wind', '#2563eb'], ['tornado', '#8b5cf6']] as const;

function txt(
  ctx: CanvasRenderingContext2D,
  str: string,
  px: number,
  py: number,
  spec: string,
  col: string | number,
  maxW?: number,
): void {
  const m = spec.endsWith('m');
  ctx.font = `${m ? spec.slice(0, -1) : spec}px ${m ? 'monospace' : 'Inter,sans-serif'}`;
  ctx.fillStyle = (C[col as number] ?? col) as string;
  ctx.fillText(str, px, py, maxW);
}

function box(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  pw: number,
  ph: number,
  rad: number,
  fill: string | number,
  stroke?: string | number,
): void {
  ctx.fillStyle = (C[fill as number] ?? fill) as string;
  if (!rad) { ctx.fillRect(px, py, pw, ph); return; }
  ctx.beginPath(); ctx.roundRect(px, py, pw, ph, rad); ctx.fill();
  if (stroke !== undefined) {
    ctx.strokeStyle = (C[stroke as number] ?? stroke) as string;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  pw: number,
  ph: number,
  l0: string,
  l1: string,
  acc: number,
  l2?: string,
): void {
  box(ctx, px, py, pw, ph, 16, 3, 10);
  txt(ctx, l0, px + 26, py + 38, '700 19m', acc, pw - 52);
  txt(ctx, l1, px + 26, py + 88, '800 31', 0, pw - 52);
  if (l2) txt(ctx, l2, px + 26, py + 126, '600 20', 8, pw - 52);
}

function drawHeroBand(ctx: CanvasRenderingContext2D, params: ShareCardRenderParams, story: boolean, seamY: number): void {
  const { data, titleResult, voice } = params;
  const stY = story ? 416 : 330;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(1080, 0); ctx.lineTo(1080, seamY - 24); ctx.lineTo(0, seamY + 24);
  ctx.closePath(); ctx.clip();
  box(ctx, 0, 0, 1080, seamY + 40, 0, 0);
  drawGfcCloudMarkOnCanvas(ctx, 72, 50, 66);
  txt(ctx, 'Graphical Forecast Creator', 156, 79, '700 26', 2);
  txt(ctx, `2026 · ${voice.toUpperCase()}`, 156, 111, '700 19m', 5);
  txt(ctx, 'FORECASTER TYPE', 72, story ? 204 : 168, '700 20m', 5);
  txt(ctx, titleResult.title, 72, story ? 272 : 226, `800 ${story ? 62 : 52}`, 3, 936);
  txt(ctx, titleResult.basisFact, 72, story ? 330 : 274, '500 23', 9, 936);
  drawShiftWordmarkOnCanvas(ctx, [760, 46, 248], [C[5], C[2], 'rgba(196,181,253,.5)']);

  const kpis: ReadonlyArray<[string, string, number]> = [
    [`${data.forecastsMade}`, 'FORECASTS', 2],
    [`${data.forecastDays}`, 'DAYS', 5],
    [`${data.longestStreakDays}d`, 'STREAK', 7],
  ];
  kpis.forEach(([val, lbl, acc], idx) => {
    const sx = 72 + idx * 319;
    box(ctx, sx, stY, 298, story ? 182 : 128, 14, 1, 'rgba(244,239,230,.16)');
    box(ctx, sx + 20, stY + 14, 258, 5, 0, acc);
    txt(ctx, val, sx + 22, stY + (story ? 102 : 76), `800 ${story ? 58 : 44}m`, acc);
    txt(ctx, lbl, sx + 22, stY + (story ? 148 : 108), '700 18m', 9);
  });
  ctx.restore();
}

function drawSeam(ctx: CanvasRenderingContext2D, seamY: number): void {
  for (const [oy, clr, lw] of [[0, 5, 8], [10, 6, 4]]) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = C[clr];
    ctx.beginPath(); ctx.moveTo(0, seamY + 24 + oy); ctx.lineTo(1080, seamY - 24 + oy); ctx.stroke();
  }
}

function drawMonthlyFallback(ctx: CanvasRenderingContext2D, params: ShareCardRenderParams, mapY: number, mapH: number): void {
  const { data, metrics } = params;
  txt(ctx, 'MONTHLY LOG', 100, mapY + 42, '700 20m', 4);
  txt(ctx, `${metrics.convectiveCount} of ${data.forecastsMade} in Mar-Jun`, 100, mapY + 84, '700 28', 0, 880);
  const baseY = mapY + mapH - 46;
  const maxM = Math.max(1, ...data.forecastsByMonth);
  data.forecastsByMonth.forEach((cnt, idx) => {
    const bx = 106 + idx * 74;
    const bh = cnt ? Math.max(14, (cnt / maxM) * (mapH - 165)) : 4;
    const conv = idx >= 2 && idx <= 5;
    box(ctx, bx, baseY - bh, 60, bh, 4, conv ? 4 : 'rgba(19,20,23,.22)');
    txt(ctx, MONTHS[idx][0], bx + 18, baseY + 26, '700 18m', conv ? 4 : 8);
  });
}

function drawCenterSection(ctx: CanvasRenderingContext2D, params: ShareCardRenderParams, mapY: number, mapH: number): void {
  const { data, metrics, boundaries } = params;
  const pts = data.monthlyCentres;
  box(ctx, 72, mapY, 936, mapH, 18, 3, 10);
  if (pts && pts.length >= 2) {
    drawTrajectoryMap(ctx, { x: 86, y: mapY + 14, width: 908, height: mapH - 64 }, boundaries, pts);
    const label = metrics.latSpanDeg !== null
      ? `Moved ${formatDegreesPlain(metrics.latSpanDeg)} north (${metrics.latMin?.toFixed(1)}-${metrics.latMax?.toFixed(1)}°N)`
      : 'Trajectory';
    txt(ctx, label, 96, mapY + mapH - 20, '700 20', 0, 888);
    return;
  }
  drawMonthlyFallback(ctx, params, mapY, mapH);
}

function drawHazardPanel(ctx: CanvasRenderingContext2D, hm: Record<'hail' | 'wind' | 'tornado', number>, curY: number, hpH: number): void {
  box(ctx, 72, curY, 936, hpH, 16, 3, 10);
  txt(ctx, 'HAZARD MIX', 98, curY + 38, '700 19m', 0);
  ctx.save(); ctx.beginPath(); ctx.roundRect(98, curY + 56, 884, 28, 7); ctx.clip();
  let cx = 98;
  HAZ.forEach(([haz, col]) => {
    const sw = (hm[haz] / 100) * 884;
    box(ctx, cx, curY + 56, sw + 1, 28, 0, col);
    cx += sw;
  });
  ctx.restore();
  HAZ.forEach(([haz, col], idx) => txt(ctx, `${haz.toUpperCase()} ${hm[haz]}%`, 98 + idx * 240, curY + hpH - 26, '700 22m', col));
}

function drawLowerSections(ctx: CanvasRenderingContext2D, params: ShareCardRenderParams, story: boolean, startY: number): void {
  const { data, metrics } = params;
  const sTxt = metrics.isSmallSample ? `${metrics.convectiveCount}/${data.forecastsMade}` : `${metrics.convectiveCount} forecasts (${metrics.convectiveSharePct}%)`;
  const best = data.gradedCount > 0 ? data.bestGradedDay : null;
  const seasonWidth = !story && best ? 458 : 936;
  const seasonHeight = story ? 152 : best ? 164 : 156;
  const seasonSub = story ? `Peak: ${MONTHS[metrics.peakMonthIndex]} (${metrics.peakMonthCount})` : best ? undefined : '<5 runs: no avg';

  drawCard(ctx, 72, startY, seasonWidth, seasonHeight, 'MAR-JUN SEASON', sTxt, 4, seasonSub);
  if (!story && best) {
    drawCard(ctx, 550, startY, 458, 164, `${data.gradedCount} GRADED`, `${best.monthLabel} ${best.day} · ${best.letterGrade}`, 6, `Best (${best.hazard})`);
  }

  let curY = startY + (story ? 180 : best ? 188 : 0);
  if (data.hazardMix && !metrics.isSmallSample) {
    drawHazardPanel(ctx, data.hazardMix, curY, story ? 172 : 154);
    curY += 200;
  }
  if (story && best) {
    drawCard(ctx, 72, curY, 936, 164, `${data.gradedCount} GRADED`, `Best Day: ${best.monthLabel} ${best.day} (${best.letterGrade}, ${best.hazard})`, 6, 'Ungraded != 0');
  }
}

function drawFooterBand(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const footY = height - 88;
  box(ctx, 0, footY, width, 88, 0, 0);
  box(ctx, 0, footY, width, 4, 0, 4);
  drawGfcCloudMarkOnCanvas(ctx, 72, footY + 21, 46);
  txt(ctx, 'gfcweather.com', 136, footY + 54, '700 28m', 2);
  ctx.textAlign = 'right';
  txt(ctx, 'YEAR IN FORECASTING 2026', width - 72, footY + 52, '600 20m', 9);
  ctx.textAlign = 'left';
}

/** Renders the complete 2026 SHIFT Share Card at exact Story (1080x1920) or Post (1080x1350) pixels. */
export function renderShareCardToCanvas(canvas: HTMLCanvasElement, params: ShareCardRenderParams): void {
  const { width, height } = SHARE_CARD_DIMENSIONS[params.format];
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const story = params.format === 'story';
  const [seamY, mapY, mapH] = story ? [720, 770, 445] : [510, 556, 285];
  ctx.textAlign = 'left';
  box(ctx, 0, 0, width, height, 0, 2);
  drawHeroBand(ctx, params, story, seamY);
  drawSeam(ctx, seamY);
  drawCenterSection(ctx, params, mapY, mapH);
  drawLowerSections(ctx, params, story, mapY + mapH + (story ? 28 : 24));
  drawFooterBand(ctx, width, height);
}

/** Exports the Share Card immediately as a PNG download without waiting for animations. */
export async function exportShareCardPng(params: Omit<ShareCardRenderParams, 'boundaries'>): Promise<void> {
  const boundaries = await loadRealBoundaries().catch(() => null);
  if (document.fonts?.ready) await document.fonts.ready;
  const canvas = document.createElement('canvas');
  renderShareCardToCanvas(canvas, { ...params, boundaries });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  const url = blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/png');
  Object.assign(document.createElement('a'), { href: url, download: `gfc-yif-2026-${params.data.datasetKey}-${params.format}.png` }).click();
  if (blob) URL.revokeObjectURL(url);
}
