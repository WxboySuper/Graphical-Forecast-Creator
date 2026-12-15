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

/** Renders the complete 2026 SHIFT Share Card at exact Story (1080x1920) or Post (1080x1350) pixels. */
export function renderShareCardToCanvas(canvas: HTMLCanvasElement, { format, data, metrics, titleResult, voice, boundaries }: ShareCardRenderParams): void {
  const { width, height } = SHARE_CARD_DIMENSIONS[format];
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { forecastsMade: fm, forecastDays: fd, longestStreakDays: ls, forecastsByMonth: byM, hazardMix: hm, monthlyCentres: pts, gradedCount: gc, bestGradedDay: bestDay } = data;
  const { latSpanDeg: laD, latMin: la0, latMax: la1, convectiveCount: cc, convectiveSharePct: cs, isSmallSample: iss, peakMonthIndex: pmi, peakMonthCount: pmc } = metrics;
  const { title, basisFact } = titleResult;

  const txt = (str: string, px: number, py: number, spec: string, col: string | number, maxW?: number) => {
    const m = spec.endsWith('m');
    ctx.font = `${m ? spec.slice(0, -1) : spec}px ${m ? 'monospace' : 'Inter,sans-serif'}`;
    ctx.fillStyle = (C[col as number] ?? col) as string;
    ctx.fillText(str, px, py, maxW);
  };
  const box = (px: number, py: number, pw: number, ph: number, rad: number, fill: string | number, stroke?: string | number) => {
    ctx.fillStyle = (C[fill as number] ?? fill) as string;
    if (!rad) { ctx.fillRect(px, py, pw, ph); return; }
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, rad); ctx.fill();
    if (stroke !== undefined) { ctx.strokeStyle = (C[stroke as number] ?? stroke) as string; ctx.lineWidth = 2; ctx.stroke(); }
  };
  const drawCard = (px: number, py: number, pw: number, ph: number, l0: string, l1: string, acc: number, l2?: string) => {
    box(px, py, pw, ph, 16, 3, 10);
    txt(l0, px + 26, py + 38, '700 19m', acc, pw - 52);
    txt(l1, px + 26, py + 88, '800 31', 0, pw - 52);
    if (l2) txt(l2, px + 26, py + 126, '600 20', 8, pw - 52);
  };

  const S = format === 'story';
  const [seamY, stY, mapY, mapH, footY] = S ? [720, 416, 770, 445, height - 88] : [510, 330, 556, 285, height - 88];

  ctx.textAlign = 'left';
  box(0, 0, width, height, 0, 2);

  ctx.save();
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(1080, 0); ctx.lineTo(1080, seamY - 24); ctx.lineTo(0, seamY + 24); ctx.closePath(); ctx.clip();
  box(0, 0, 1080, seamY + 40, 0, 0);
  drawGfcCloudMarkOnCanvas(ctx, 72, 50, 66);
  txt('Graphical Forecast Creator', 156, 79, '700 26', 2);
  txt(`2026 · ${voice.toUpperCase()}`, 156, 111, '700 19m', 5);
  txt('FORECASTER TYPE', 72, S ? 204 : 168, '700 20m', 5);
  txt(title, 72, S ? 272 : 226, `800 ${S ? 62 : 52}`, 3, 936);
  txt(basisFact, 72, S ? 330 : 274, '500 23', 9, 936);
  drawShiftWordmarkOnCanvas(ctx, [760, 46, 248], [C[5], C[2], 'rgba(196,181,253,.5)']);

  [[`${fm}`, 'FORECASTS', 2], [`${fd}`, 'DAYS', 5], [`${ls}d`, 'STREAK', 7]].forEach(([val, lbl, acc], idx) => {
    const sx = 72 + idx * 319;
    box(sx, stY, 298, S ? 182 : 128, 14, 1, 'rgba(244,239,230,.16)');
    box(sx + 20, stY + 14, 258, 5, 0, acc);
    txt(val as string, sx + 22, stY + (S ? 102 : 76), `800 ${S ? 58 : 44}m`, acc);
    txt(lbl as string, sx + 22, stY + (S ? 148 : 108), '700 18m', 9);
  });
  ctx.restore();

  for (const [oy, clr, lw] of [[0, 5, 8], [10, 6, 4]]) {
    ctx.lineWidth = lw; ctx.strokeStyle = C[clr];
    ctx.beginPath(); ctx.moveTo(0, seamY + 24 + oy); ctx.lineTo(1080, seamY - 24 + oy); ctx.stroke();
  }

  box(72, mapY, 936, mapH, 18, 3, 10);
  if ((pts?.length ?? 0) >= 2 && pts) {
    drawTrajectoryMap(ctx, { x: 86, y: mapY + 14, width: 908, height: mapH - 64 }, boundaries, pts);
    txt(laD !== null ? `Moved ${formatDegreesPlain(laD)} north (${la0?.toFixed(1)}-${la1?.toFixed(1)}°N)` : 'Trajectory', 96, mapY + mapH - 20, '700 20', 0, 888);
  } else {
    txt('MONTHLY LOG', 100, mapY + 42, '700 20m', 4);
    txt(`${cc} of ${fm} in Mar-Jun`, 100, mapY + 84, '700 28', 0, 880);
    const baseY = mapY + mapH - 46;
    const maxM = Math.max(1, ...byM);
    byM.forEach((cnt, idx) => {
      const bx = 106 + idx * 74;
      const bh = cnt ? Math.max(14, (cnt / maxM) * (mapH - 165)) : 4;
      const conv = idx >= 2 && idx <= 5;
      box(bx, baseY - bh, 60, bh, 4, conv ? 4 : 'rgba(19,20,23,.22)');
      txt(MONTHS[idx][0], bx + 18, baseY + 26, '700 18m', conv ? 4 : 8);
    });
  }

  const sTxt = iss ? `${cc}/${fm}` : `${cc} forecasts (${cs}%)`;
  const best = gc > 0 ? bestDay : null;
  let curY = mapY + mapH + (S ? 28 : 24);
  drawCard(72, curY, !S && best ? 458 : 936, S ? 152 : best ? 164 : 156, 'MAR-JUN SEASON', sTxt, 4, S ? `Peak: ${MONTHS[pmi]} (${pmc})` : best ? undefined : '<5 runs: no avg');
  if (!S && best) drawCard(550, curY, 458, 164, `${gc} GRADED`, `${best.monthLabel} ${best.day} · ${best.letterGrade}`, 6, `Best (${best.hazard})`);
  curY += S ? 180 : best ? 188 : 0;

  if (hm && !iss) {
    const hpH = S ? 172 : 154;
    box(72, curY, 936, hpH, 16, 3, 10);
    txt('HAZARD MIX', 98, curY + 38, '700 19m', 0);
    ctx.save(); ctx.beginPath(); ctx.roundRect(98, curY + 56, 884, 28, 7); ctx.clip();
    let cx = 98;
    HAZ.forEach(([haz, col]) => {
      const sw = (hm[haz] / 100) * 884;
      box(cx, curY + 56, sw + 1, 28, 0, col);
      cx += sw;
    });
    ctx.restore();
    HAZ.forEach(([haz, col], idx) => txt(`${haz.toUpperCase()} ${hm[haz]}%`, 98 + idx * 240, curY + hpH - 26, '700 22m', col));
    curY += 200;
  }

  if (S && best) drawCard(72, curY, 936, 164, `${gc} GRADED`, `Best Day: ${best.monthLabel} ${best.day} (${best.letterGrade}, ${best.hazard})`, 6, 'Ungraded != 0');

  box(0, footY, width, 88, 0, 0);
  box(0, footY, width, 4, 0, 4);
  drawGfcCloudMarkOnCanvas(ctx, 72, footY + 21, 46);
  txt('gfcweather.com', 136, footY + 54, '700 28m', 2);
  ctx.textAlign = 'right';
  txt('YEAR IN FORECASTING 2026', width - 72, footY + 52, '600 20m', 9);
  ctx.textAlign = 'left';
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
