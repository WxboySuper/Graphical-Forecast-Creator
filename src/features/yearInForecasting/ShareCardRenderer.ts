/**
 * Deterministic 2D Canvas PNG renderer & exporter for the 2026 SHIFT Share Card.
 */
import { drawGfcCloudMarkOnCanvas } from './GfcCloudMark';
import { drawTrajectoryMap, loadRealBoundaries, type ProjectedBoundaries } from './geoMap';
import { MONTHS } from './fixtures';
import type { ForecasterTitleResult, RecapDerivedMetrics, ShareCardFormat, YearInForecastingData, YearRecapVoice } from './types';

export const SHARE_CARD_DIMENSIONS: Record<ShareCardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
};

const SF = 'Inter,system-ui,sans-serif', MF = 'ui-monospace,Consolas,monospace';
const HC = ['#16a34a', '#2563eb', '#8b5cf6'] as const;
const f = (wt: number, sz: number, mono?: boolean) => `${wt} ${sz}px ${mono ? MF : SF}`;

const box = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string) => {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
};
const txt = (ctx: CanvasRenderingContext2D, t: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left', maxW?: number) => {
  ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(t, x, y, maxW);
};

/** Renders the complete 2026 SHIFT Share Card at exact Story or Post pixels. */
export function renderShareCardToCanvas(
  canvas: HTMLCanvasElement,
  params: {
    format: ShareCardFormat; data: YearInForecastingData; metrics: RecapDerivedMetrics;
    titleResult: ForecasterTitleResult; voice: YearRecapVoice; boundaries: ProjectedBoundaries | null;
  },
): void {
  const { width: w, height: h } = SHARE_CARD_DIMENSIONS[params.format];
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { data: d, metrics: m, titleResult: tr, voice, boundaries } = params;
  const st = params.format === 'story', s = (a: number, b: number) => (st ? a : b);
  const seamY = s(850, 585), pad = 72, cw = 936;
  const DARK = '#0c1724', INK = '#0f172a', BLUE = '#2563eb', CYAN = '#38bdf8', BD = 'rgba(15,23,42,0.14)', F20 = f(700, 20, true);
  const panel = (y: number, ph: number, lbl: string, val?: string, vy = 94, fs = 34, col = BLUE) => {
    box(ctx, pad, y, cw, ph, 20, '#fff', BD); txt(ctx, lbl, 100, y + 40, F20, col);
    if (val) txt(ctx, val, 100, y + vy, f(800, fs), INK, 'left', cw - 56);
  };

  ctx.fillStyle = '#f4f7f9'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(37,99,235,0.08)';
  for (let gx = 24; gx < w; gx += 28) for (let gy = seamY + 12; gy < h - 90; gy += 28) ctx.fillRect(gx, gy, 2.5, 2.5);

  ctx.save();
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, seamY - 34); ctx.lineTo(0, seamY + 34); ctx.closePath(); ctx.clip();
  const ug = ctx.createLinearGradient(0, 0, w, seamY); ug.addColorStop(0, '#091320'); ug.addColorStop(1, '#102238');
  ctx.fillStyle = ug; ctx.fillRect(0, 0, w, seamY + 60);

  drawGfcCloudMarkOnCanvas(ctx, pad, 66, 84, '#f8fafc', true);
  txt(ctx, 'Graphical Forecast Creator', 176, 98, f(700, 28), '#f8fafc');
  txt(ctx, `2026 // SHIFT // ${voice.toUpperCase()}`, 176, 130, f(700, 21, true), CYAN);
  txt(ctx, 'SHIFT', w - 68, 142, f(800, s(96, 78)), 'rgba(56,189,248,0.22)', 'right');

  txt(ctx, 'FORECASTER TYPE', pad, s(255, 205), f(700, 22, true), '#7dd3fc');
  txt(ctx, tr.title, pad, s(328, 266), f(800, s(66, 54)), '#fff', 'left', cw);
  txt(ctx, tr.basisFact, pad, s(390, 318), f(500, 25), '#cbd5e1', 'left', cw);

  const statY = s(570, 412), sw = (cw - 40) / 3;
  [[`${d.forecastsMade}`, 'FORECASTS'], [`${d.forecastDays}`, 'FORECAST DAYS'], [`${d.longestStreakDays}d`, 'STREAK']].forEach(([v, l], i) => {
    const sx = pad + i * (sw + 20);
    box(ctx, sx, statY, sw, s(168, 124), 20, 'rgba(15,23,42,0.72)', 'rgba(56,189,248,0.34)');
    txt(ctx, v, sx + 26, statY + s(84, 64), f(800, s(62, 50), true), '#f8fafc');
    txt(ctx, l, sx + 26, statY + s(130, 100), F20, '#7dd3fc');
  });
  ctx.restore();

  const sg = ctx.createLinearGradient(0, seamY + 34, w, seamY - 34); sg.addColorStop(0, '#0284c7'); sg.addColorStop(0.5, CYAN); sg.addColorStop(1, BLUE);
  ctx.strokeStyle = sg; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(0, seamY + 34); ctx.lineTo(w, seamY - 34); ctx.stroke();

  const ly = seamY + s(56, 48), mh = s(440, 260);
  if (d.monthlyCentres && d.monthlyCentres.length >= 2) {
    box(ctx, pad, ly, cw, mh, 24, DARK, BD);
    drawTrajectoryMap(ctx, { x: pad + 16, y: ly + 14, width: cw - 32, height: mh - 62 }, boundaries, d.monthlyCentres);
    txt(ctx, m.latSpanDeg !== null ? `CENTRES | ${m.latMin?.toFixed(1)}N TO ${m.latMax?.toFixed(1)}N (${m.latSpanDeg.toFixed(1)} DEG)` : 'FOCUS CENTRES', pad + 26, ly + mh - 20, F20, '#94a3b8');
  } else {
    panel(ly, mh, 'MONTHLY LOG', `${m.convectiveCount} of ${d.forecastsMade} in Mar-Jun`, 96);
    const baseY = ly + mh - 44, maxC = Math.max(1, ...d.forecastsByMonth), bw = (cw - 218) / 12;
    d.forecastsByMonth.forEach((c, i) => {
      const bx = 104 + i * (bw + 14), bh = c > 0 ? Math.max(14, (c / maxC) * (mh - 175)) : 4;
      box(ctx, bx, baseY - bh, bw, bh, 5, i >= 2 && i <= 5 ? BLUE : 'rgba(100,116,139,0.35)');
      txt(ctx, MONTHS[i][0], bx + bw * 0.32, baseY + 24, f(700, 17, true), '#475569');
    });
  }

  let cy = ly + mh + s(36, 24);
  const sh = s(136, 112);
  panel(cy, sh, 'MAR-JUN SEASON', m.isSmallSample ? `${m.convectiveCount} of ${d.forecastsMade} forecasts` : `${m.convectiveCount} forecasts (${m.convectiveSharePct}%)`, s(96, 86));
  cy += sh + s(26, 18);

  if (d.hazardMix && !m.isSmallSample) {
    const mixH = s(156, 128), bx = 100, bw = cw - 56, by = cy + 56, hs = ['hail', 'wind', 'tornado'] as const;
    panel(cy, mixH, 'HAZARD MIX', undefined, 0, 0, INK);
    ctx.save(); ctx.beginPath(); ctx.roundRect(bx, by, bw, 26, 8); ctx.clip();
    let hx = bx;
    hs.forEach((k, i) => { const sw2 = (d.hazardMix![k] / 100) * bw; ctx.fillStyle = HC[i]; ctx.fillRect(hx, by, sw2 + 1, 26); hx += sw2; });
    ctx.restore();
    hs.forEach((k, i) => txt(ctx, `${k.toUpperCase()} ${d.hazardMix![k]}%`, bx + i * 220, cy + s(124, 112), f(700, 24, true), HC[i]));
    cy += mixH + s(26, 18);
  }

  if (d.gradedCount > 0 && d.bestGradedDay) {
    const b = d.bestGradedDay, bestTxt = `${b.monthLabel} ${b.day} (${b.letterGrade}, ${b.hazard})`;
    if (st) panel(cy, 128, `VERIFICATION | ${d.gradedCount} GRADED`, `Best Day: ${bestTxt}`, 94, 36, '#475569');
    else txt(ctx, `${d.gradedCount} GRADED | BEST: ${bestTxt.toUpperCase()}`, pad, cy + 26, f(700, 24, true), INK);
  }

  const fy = h - 88;
  ctx.fillStyle = DARK; ctx.fillRect(0, fy, w, 88);
  drawGfcCloudMarkOnCanvas(ctx, pad, fy + 23, 52, CYAN);
  txt(ctx, 'gfcweather.com', 142, fy + 54, f(700, 30, true), '#f8fafc');
  txt(ctx, 'YEAR IN FORECASTING 2026', w - pad, fy + 52, f(600, 22, true), '#94a3b8', 'right');
}

/** Exports the Share Card immediately as a PNG download without waiting for animations. */
export async function exportShareCardPng(params: {
  format: ShareCardFormat; data: YearInForecastingData; metrics: RecapDerivedMetrics;
  titleResult: ForecasterTitleResult; voice: YearRecapVoice;
}): Promise<void> {
  const boundaries = await loadRealBoundaries().catch(() => null);
  if (typeof document !== 'undefined' && document.fonts?.ready) await document.fonts.ready;
  const canvas = document.createElement('canvas');
  renderShareCardToCanvas(canvas, { ...params, boundaries });
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  const url = blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/png');
  const a = document.createElement('a'); a.href = url; a.download = `gfc-yif-2026-${params.data.datasetKey}-${params.format}.png`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  if (blob) URL.revokeObjectURL(url);
}
