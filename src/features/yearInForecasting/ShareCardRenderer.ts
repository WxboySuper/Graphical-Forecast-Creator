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

interface TextSpec {
  t: string;
  x: number;
  y: number;
  f: string;
  c: string | number;
  w?: number;
}

interface BoxSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  r?: number;
  f: string | number;
  s?: string | number;
}

interface CardSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  l: string;
  v: string;
  a: number;
  sub?: string;
}

const colorAt = (col: string | number): string => (C[col as number] ?? col) as string;

function txt(ctx: CanvasRenderingContext2D, spec: TextSpec): void {
  const m = spec.f.endsWith('m');
  ctx.font = `${m ? spec.f.slice(0, -1) : spec.f}px ${m ? 'monospace' : 'Inter,sans-serif'}`;
  ctx.fillStyle = colorAt(spec.c);
  ctx.fillText(spec.t, spec.x, spec.y, spec.w);
}

function box(ctx: CanvasRenderingContext2D, spec: BoxSpec): void {
  ctx.fillStyle = colorAt(spec.f);
  if (!spec.r) {
    ctx.fillRect(spec.x, spec.y, spec.w, spec.h);
    return;
  }
  ctx.beginPath();
  ctx.roundRect(spec.x, spec.y, spec.w, spec.h, spec.r);
  ctx.fill();
  if (spec.s !== undefined) {
    ctx.strokeStyle = colorAt(spec.s);
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawCard(ctx: CanvasRenderingContext2D, spec: CardSpec): void {
  box(ctx, { x: spec.x, y: spec.y, w: spec.w, h: spec.h, r: 16, f: 3, s: 10 });
  txt(ctx, { t: spec.l, x: spec.x + 26, y: spec.y + 38, f: '700 19m', c: spec.a, w: spec.w - 52 });
  txt(ctx, { t: spec.v, x: spec.x + 26, y: spec.y + 88, f: '800 31', c: 0, w: spec.w - 52 });
  if (spec.sub) txt(ctx, { t: spec.sub, x: spec.x + 26, y: spec.y + 126, f: '600 20', c: 8, w: spec.w - 52 });
}

function drawHeroKpis(ctx: CanvasRenderingContext2D, data: YearInForecastingData, story: boolean): void {
  const stY = story ? 416 : 330;
  const kpis: ReadonlyArray<[string, string, number]> = [
    [`${data.forecastsMade}`, 'FORECASTS', 2],
    [`${data.forecastDays}`, 'DAYS', 5],
    [`${data.longestStreakDays}d`, 'STREAK', 7],
  ];
  kpis.forEach(([val, lbl, acc], idx) => {
    const sx = 72 + idx * 319;
    box(ctx, { x: sx, y: stY, w: 298, h: story ? 182 : 128, r: 14, f: 1, s: 'rgba(244,239,230,.16)' });
    box(ctx, { x: sx + 20, y: stY + 14, w: 258, h: 5, f: acc });
    txt(ctx, { t: val, x: sx + 22, y: stY + (story ? 102 : 76), f: `800 ${story ? 58 : 44}m`, c: acc });
    txt(ctx, { t: lbl, x: sx + 22, y: stY + (story ? 148 : 108), f: '700 18m', c: 9 });
  });
}

function drawHeroBand(ctx: CanvasRenderingContext2D, params: ShareCardRenderParams, seamY: number): void {
  const story = params.format === 'story';
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(1080, 0); ctx.lineTo(1080, seamY - 24); ctx.lineTo(0, seamY + 24);
  ctx.closePath(); ctx.clip();
  box(ctx, { x: 0, y: 0, w: 1080, h: seamY + 40, f: 0 });
  drawGfcCloudMarkOnCanvas(ctx, 72, 50, 66);
  txt(ctx, { t: 'Graphical Forecast Creator', x: 156, y: 79, f: '700 26', c: 2 });
  txt(ctx, { t: `2026 · ${params.voice.toUpperCase()}`, x: 156, y: 111, f: '700 19m', c: 5 });
  txt(ctx, { t: 'FORECASTER TYPE', x: 72, y: story ? 204 : 168, f: '700 20m', c: 5 });
  txt(ctx, { t: params.titleResult.title, x: 72, y: story ? 272 : 226, f: `800 ${story ? 62 : 52}`, c: 3, w: 936 });
  txt(ctx, { t: params.titleResult.basisFact, x: 72, y: story ? 330 : 274, f: '500 23', c: 9, w: 936 });
  drawShiftWordmarkOnCanvas(ctx, [760, 46, 248], [C[5], C[2], 'rgba(196,181,253,.5)']);
  drawHeroKpis(ctx, params.data, story);
  ctx.restore();
}

function drawSeam(ctx: CanvasRenderingContext2D, seamY: number): void {
  for (const [oy, clr, lw] of [[0, 5, 8], [10, 6, 4]]) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = C[clr];
    ctx.beginPath(); ctx.moveTo(0, seamY + 24 + oy); ctx.lineTo(1080, seamY - 24 + oy); ctx.stroke();
  }
}

function drawMonthlyFallback(ctx: CanvasRenderingContext2D, params: ShareCardRenderParams, rect: { y: number; h: number }): void {
  const { data, metrics } = params;
  txt(ctx, { t: 'MONTHLY LOG', x: 100, y: rect.y + 42, f: '700 20m', c: 4 });
  txt(ctx, { t: `${metrics.convectiveCount} of ${data.forecastsMade} in Mar-Jun`, x: 100, y: rect.y + 84, f: '700 28', c: 0, w: 880 });
  const baseY = rect.y + rect.h - 46;
  const maxM = Math.max(1, ...data.forecastsByMonth);
  data.forecastsByMonth.forEach((cnt, idx) => {
    const bx = 106 + idx * 74;
    const bh = cnt ? Math.max(14, (cnt / maxM) * (rect.h - 165)) : 4;
    const conv = idx >= 2 && idx <= 5;
    box(ctx, { x: bx, y: baseY - bh, w: 60, h: bh, r: 4, f: conv ? 4 : 'rgba(19,20,23,.22)' });
    txt(ctx, { t: MONTHS[idx][0], x: bx + 18, y: baseY + 26, f: '700 18m', c: conv ? 4 : 8 });
  });
}

function drawCenterSection(ctx: CanvasRenderingContext2D, params: ShareCardRenderParams, rect: { y: number; h: number }): void {
  const { data, metrics, boundaries } = params;
  const pts = data.monthlyCentres;
  box(ctx, { x: 72, y: rect.y, w: 936, h: rect.h, r: 18, f: 3, s: 10 });
  if (pts && pts.length >= 2) {
    drawTrajectoryMap(ctx, { bounds: { x: 86, y: rect.y + 14, width: 908, height: rect.h - 64 }, boundaries, centres: pts });
    const label = metrics.latSpanDeg !== null
      ? `Moved ${formatDegreesPlain(metrics.latSpanDeg)} north (${metrics.latMin?.toFixed(1)}-${metrics.latMax?.toFixed(1)}°N)`
      : 'Trajectory';
    txt(ctx, { t: label, x: 96, y: rect.y + rect.h - 20, f: '700 20', c: 0, w: 888 });
    return;
  }
  drawMonthlyFallback(ctx, params, rect);
}

function drawHazardPanel(ctx: CanvasRenderingContext2D, hm: Record<'hail' | 'wind' | 'tornado', number>, rect: { y: number; h: number }): void {
  box(ctx, { x: 72, y: rect.y, w: 936, h: rect.h, r: 16, f: 3, s: 10 });
  txt(ctx, { t: 'HAZARD MIX', x: 98, y: rect.y + 38, f: '700 19m', c: 0 });
  ctx.save(); ctx.beginPath(); ctx.roundRect(98, rect.y + 56, 884, 28, 7); ctx.clip();
  let cx = 98;
  HAZ.forEach(([haz, col]) => {
    const sw = (hm[haz] / 100) * 884;
    box(ctx, { x: cx, y: rect.y + 56, w: sw + 1, h: 28, f: col });
    cx += sw;
  });
  ctx.restore();
  HAZ.forEach(([haz, col], idx) => txt(ctx, { t: `${haz.toUpperCase()} ${hm[haz]}%`, x: 98 + idx * 240, y: rect.y + rect.h - 26, f: '700 22m', c: col }));
}

const buildSeasonCardSpec = (params: ShareCardRenderParams, story: boolean, startY: number): CardSpec => {
  const { data, metrics } = params;
  const sTxt = metrics.isSmallSample ? `${metrics.convectiveCount}/${data.forecastsMade}` : `${metrics.convectiveCount} forecasts (${metrics.convectiveSharePct}%)`;
  const hasBest = data.gradedCount > 0 && Boolean(data.bestGradedDay);
  if (story) {
    return { x: 72, y: startY, w: 936, h: 152, l: 'MAR-JUN SEASON', v: sTxt, a: 4, sub: `Peak: ${MONTHS[metrics.peakMonthIndex]} (${metrics.peakMonthCount})` };
  }
  return hasBest
    ? { x: 72, y: startY, w: 458, h: 164, l: 'MAR-JUN SEASON', v: sTxt, a: 4 }
    : { x: 72, y: startY, w: 936, h: 156, l: 'MAR-JUN SEASON', v: sTxt, a: 4, sub: '<5 runs: no avg' };
};

function getLowerOffsets(params: ShareCardRenderParams, story: boolean, startY: number): { hazardY: number; bestY: number } {
  const hasBest = params.data.gradedCount > 0 && Boolean(params.data.bestGradedDay);
  const hazardY = startY + (story ? 180 : hasBest ? 188 : 0);
  const hasHazard = Boolean(params.data.hazardMix) && !params.metrics.isSmallSample;
  return { hazardY, bestY: hazardY + (hasHazard ? 200 : 0) };
}

function collectLowerCards(params: ShareCardRenderParams, story: boolean, startY: number, bestY: number): CardSpec[] {
  const cards = [buildSeasonCardSpec(params, story, startY)];
  const best = params.data.gradedCount > 0 ? params.data.bestGradedDay : null;
  if (!best) return cards;
  const label = `${params.data.gradedCount} GRADED`;
  if (story) {
    cards.push({ x: 72, y: bestY, w: 936, h: 164, l: label, v: `Best Day: ${best.monthLabel} ${best.day} (${best.letterGrade}, ${best.hazard})`, a: 6, sub: 'Ungraded != 0' });
    return cards;
  }
  cards.push({ x: 550, y: startY, w: 458, h: 164, l: label, v: `${best.monthLabel} ${best.day} · ${best.letterGrade}`, a: 6, sub: `Best (${best.hazard})` });
  return cards;
}

function drawLowerSections(ctx: CanvasRenderingContext2D, params: ShareCardRenderParams, startY: number): void {
  const story = params.format === 'story';
  const { hazardY, bestY } = getLowerOffsets(params, story, startY);
  collectLowerCards(params, story, startY, bestY).forEach((card) => drawCard(ctx, card));
  if (params.data.hazardMix && !params.metrics.isSmallSample) {
    drawHazardPanel(ctx, params.data.hazardMix, { y: hazardY, h: story ? 172 : 154 });
  }
}

function drawFooterBand(ctx: CanvasRenderingContext2D, size: { width: number; height: number }): void {
  const footY = size.height - 88;
  box(ctx, { x: 0, y: footY, w: size.width, h: 88, f: 0 });
  box(ctx, { x: 0, y: footY, w: size.width, h: 4, f: 4 });
  drawGfcCloudMarkOnCanvas(ctx, 72, footY + 21, 46);
  txt(ctx, { t: 'gfcweather.com', x: 136, y: footY + 54, f: '700 28m', c: 2 });
  ctx.textAlign = 'right';
  txt(ctx, { t: 'YEAR IN FORECASTING 2026', x: size.width - 72, y: footY + 52, f: '600 20m', c: 9 });
  ctx.textAlign = 'left';
}

/** Renders the complete 2026 SHIFT Share Card at exact Story (1080x1920) or Post (1080x1350) pixels. */
export function renderShareCardToCanvas(canvas: HTMLCanvasElement, params: ShareCardRenderParams): void {
  const dims = SHARE_CARD_DIMENSIONS[params.format];
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const story = params.format === 'story';
  const [seamY, mapY, mapH] = story ? [720, 770, 445] : [510, 556, 285];
  ctx.textAlign = 'left';
  box(ctx, { x: 0, y: 0, w: dims.width, h: dims.height, f: 2 });
  drawHeroBand(ctx, params, seamY);
  drawSeam(ctx, seamY);
  drawCenterSection(ctx, params, { y: mapY, h: mapH });
  drawLowerSections(ctx, params, mapY + mapH + (story ? 28 : 24));
  drawFooterBand(ctx, dims);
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
