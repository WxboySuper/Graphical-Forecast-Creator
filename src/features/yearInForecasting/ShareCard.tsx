/**
 * Share card drawn on canvas at its exact export size, so the PNG never
 * depends on an animation finishing or a layout engine re-rendering the
 * page. The two plates and the fault seam carry over from the scenes.
 */
import React, { useEffect } from 'react';
import { MONTH_LABELS, type YearInForecastingData } from './fixture';

export type CardFormat = 'story' | 'post';

export const CARD_DIMENSIONS: Record<CardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
};

const HAZARD_COLORS: Record<string, string> = {
  hail: '#7dd3fc',
  wind: '#5eead4',
  tornado: '#c4b5fd',
};

const capitalize = (text: string): string => `${text[0].toUpperCase()}${text.slice(1)}`;

/** Splits text into lines that fit maxWidth at the current font. */
const wrapLines = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] => {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(' ')) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines;
};

/** GFC cloud mark outline, matching the right half of the marketing brand lockup. */
const drawCloud = (ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, color: string): void => {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(38, 108);
  ctx.lineTo(182, 108);
  ctx.bezierCurveTo(206, 108, 214, 80, 196, 64);
  ctx.bezierCurveTo(184, 40, 152, 34, 134, 46);
  ctx.bezierCurveTo(120, 20, 80, 18, 64, 40);
  ctx.bezierCurveTo(40, 46, 30, 68, 40, 86);
  ctx.bezierCurveTo(30, 102, 32, 108, 38, 108);
  ctx.closePath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 11;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
};

interface ShareCardProps {
  data: YearInForecastingData;
  title: string;
  format: CardFormat;
}

/** Draws the card for one format. Exported for the download button in the page. */
export const drawShareCard = (canvas: HTMLCanvasElement, data: YearInForecastingData, title: string, format: CardFormat): void => {
  const { width: W, height: H } = CARD_DIMENSIONS[format];
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const u = H / 1920;
  const margin = 88;
  // Vertical anchors differ per format so the post card does not inherit
  // the story card's tall whitespace rhythm.
  const anchors =
    format === 'story'
      ? { kicker: 0.3, stats: 0.585, bar: 0.725, chip: 0.815, footer: 0.92 }
      : { kicker: 0.24, stats: 0.515, bar: 0.67, chip: 0.79, footer: 0.905 };
  // A soft dark halo keeps glyphs readable where the seam passes behind
  // text, so the fault never slices through a letter.
  const paintText = (text: string, x: number, y: number): void => {
    ctx.strokeStyle = 'rgba(8, 13, 20, 0.55)';
    ctx.lineWidth = 9 * u;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  };

  ctx.fillStyle = '#1b2f2f';
  ctx.fillRect(0, 0, W, H);

  const seam: Array<[number, number]> = [
    [0.585, 0],
    [0.532, 0.18],
    [0.565, 0.36],
    [0.5, 0.54],
    [0.532, 0.72],
    [0.463, 0.88],
    [0.44, 1],
  ];
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (const [fx, fy] of seam) {
    ctx.lineTo(fx * W, fy * H);
  }
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fillStyle = '#142842';
  ctx.fill();

  ctx.beginPath();
  seam.forEach(([fx, fy], index) => {
    if (index === 0) ctx.moveTo(fx * W, fy * H);
    else ctx.lineTo(fx * W, fy * H);
  });
  ctx.strokeStyle = 'rgba(103,232,249,0.16)';
  ctx.lineWidth = 20 * u;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(125,211,252,0.95)';
  ctx.lineWidth = 4 * u;
  ctx.stroke();

  drawCloud(ctx, margin, 58 * u, 0.95 * u, '#f4f4f5');
  ctx.fillStyle = '#f4f4f5';
  ctx.font = `800 ${46 * u}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  paintText('GFC', margin + 235 * u, 58 * u + 92 * u);
  ctx.font = `600 ${28 * u}px ui-monospace, monospace`;
  ctx.fillStyle = 'rgba(165,243,252,0.8)';
  ctx.textAlign = 'right';
  paintText('YEAR IN FORECASTING', W - margin, 58 * u + 92 * u);
  ctx.textAlign = 'left';

  ctx.font = `600 ${32 * u}px ui-monospace, monospace`;
  ctx.fillStyle = '#67e8f9';
  paintText('2026 · SHIFT', margin, H * anchors.kicker);

  ctx.fillStyle = '#ffffff';
  ctx.font = `850 ${100 * u}px system-ui, sans-serif`;
  const titleLines = wrapLines(ctx, title, W - margin * 2 - 120 * u);
  titleLines.forEach((line, index) => {
    paintText(line, margin, H * anchors.kicker + (92 + index * 112) * u);
  });

  const statsY = H * anchors.stats;
  ctx.strokeStyle = 'rgba(244,244,245,0.25)';
  ctx.lineWidth = 2 * u;
  ctx.beginPath();
  ctx.moveTo(margin, statsY - 52 * u);
  ctx.lineTo(W - margin, statsY - 52 * u);
  ctx.stroke();
  const stats: Array<{ value: number; label: string }> = [
    { value: data.forecasts, label: 'Forecasts made' },
    { value: data.forecastDays, label: 'Forecast days' },
    { value: data.longestStreakDays, label: 'Longest streak, days' },
  ];
  const columnWidth = (W - margin * 2) / stats.length;
  stats.forEach((stat, index) => {
    const x = margin + index * columnWidth;
    ctx.fillStyle = '#ffffff';
    ctx.font = `850 ${88 * u}px system-ui, sans-serif`;
    paintText(String(stat.value), x, statsY + 36 * u);
    ctx.font = `600 ${26 * u}px ui-monospace, monospace`;
    ctx.fillStyle = 'rgba(212,212,216,0.85)';
    wrapLines(ctx, stat.label.toUpperCase(), columnWidth - 28 * u).forEach((line, lineIndex) => {
      paintText(line, x, statsY + (84 + lineIndex * 36) * u);
    });
  });

  if (!data.hazardMix) {
    const activeMonths = data.forecastsByMonth
      .map((count, index) => (count > 0 ? MONTH_LABELS[index] : null))
      .filter(Boolean)
      .join(' · ');
    if (activeMonths) {
      ctx.font = `600 ${30 * u}px ui-monospace, monospace`;
      ctx.fillStyle = 'rgba(165, 243, 252, 0.85)';
      paintText(`Forecasts in ${activeMonths}`, margin, statsY + 210 * u);
    }
  }

  if (data.hazardMix) {
    const barY = H * anchors.bar;
    const barHeight = 36 * u;
    const barWidth = W - margin * 2;
    let cursor = margin;
    for (const entry of data.hazardMix) {
      const segmentWidth = entry.share * barWidth;
      ctx.fillStyle = HAZARD_COLORS[entry.hazard];
      ctx.fillRect(cursor, barY, segmentWidth, barHeight);
      ctx.font = `600 ${26 * u}px ui-monospace, monospace`;
      ctx.fillStyle = 'rgba(244,244,245,0.9)';
      ctx.textAlign = 'center';
      paintText(`${capitalize(entry.hazard)} ${Math.round(entry.share * 100)}%`, cursor + segmentWidth / 2, barY + barHeight + 46 * u);
      ctx.textAlign = 'left';
      cursor += segmentWidth;
    }
  }

  if (data.bestGradedDay) {
    const chipY = H * anchors.chip;
    const chipText = `Best graded day · ${data.bestGradedDay.dateLabel} · ${data.bestGradedDay.grade} · ${capitalize(data.bestGradedDay.hazard)}`;
    ctx.font = `600 ${32 * u}px system-ui, sans-serif`;
    const chipWidth = ctx.measureText(chipText).width + 64 * u;
    ctx.beginPath();
    ctx.roundRect(margin, chipY, chipWidth, 76 * u, 38 * u);
    ctx.fillStyle = 'rgba(244,244,245,0.07)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(103,232,249,0.55)';
    ctx.lineWidth = 2 * u;
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    paintText(chipText, margin + 32 * u, chipY + 50 * u);
  }

  // Sparse cards have no hazard bar or best-day chip, so the footer moves
  // up instead of leaving a blank band under the stats.
  const footerY = data.hazardMix || data.bestGradedDay ? anchors.footer : anchors.stats + 0.3;
  ctx.fillStyle = '#ffffff';
  ctx.font = `850 ${58 * u}px system-ui, sans-serif`;
  paintText('gfcweather.com', margin, H * footerY);
  ctx.font = `500 ${27 * u}px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(212,212,216,0.8)';
  paintText('Graphical Forecast Creator · Year in Forecasting 2026', margin, H * footerY + 48 * u);
};

interface ShareCardCanvasProps extends ShareCardProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
}

export const ShareCardCanvas: React.FC<ShareCardCanvasProps> = ({ data, title, format, canvasRef }) => {
  useEffect(() => {
    if (canvasRef.current) {
      drawShareCard(canvasRef.current, data, title, format);
    }
  }, [canvasRef, data, title, format]);

  const { width, height } = CARD_DIMENSIONS[format];
  return (
    <canvas
      ref={canvasRef}
      className="yif-card-canvas"
      width={width}
      height={height}
      role="img"
      aria-label={`Share card, ${format} size, ${width} by ${height}, with your Year in Forecasting title and counts`}
    />
  );
};
