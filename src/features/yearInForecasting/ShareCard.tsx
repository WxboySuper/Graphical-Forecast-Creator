/**
 * Share card poster, drawn on canvas at exact export size.
 *
 * Composition follows the round 2 design: bone paper ground, warm ink type,
 * oxide rust accents, the custom SHIFT strata wordmark up top, and a real
 * basemap mosaic carrying the monthly focus centres. The fault band sits in
 * an empty channel between blocks. No letter of type crosses it.
 */
import React, { useEffect } from 'react';
import { MONTH_LABELS, type FocusCentre, type YearInForecastingData } from './fixture';
import { drawShiftWordmark } from './ShiftWordmark';

export type CardFormat = 'story' | 'post';

export const CARD_DIMENSIONS: Record<CardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
};

const PAPER = '#E9DFC6';
const INK = '#211A13';
const RUST = '#B44A2A';
const MOSS = '#66713F';
const SAND = '#C8A15C';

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

/* ---------- Real basemap mosaic for the focus track ---------- */

interface MapViewport {
  zoom: number;
  scale: number;
  originX: number;
  originY: number;
}

interface LoadedMapTile {
  tx: number;
  ty: number;
  image: HTMLCanvasElement;
}

const projectToWorld = (lon: number, lat: number, zoom: number): { x: number; y: number } => {
  const size = 256 * 2 ** zoom;
  const latRad = (lat * Math.PI) / 180;
  return {
    x: ((lon + 180) / 360) * size,
    y: ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * size,
  };
};

/** Picks a zoom and crop so the focus centres fill the card map rectangle. */
const computeViewport = (centres: FocusCentre[], rectWidth: number, rectHeight: number): MapViewport => {
  const lons = centres.map((c) => c.lon);
  const lats = centres.map((c) => c.lat);
  const minLon = Math.min(...lons) - 1.5;
  const maxLon = Math.max(...lons) + 1.5;
  const minLat = Math.min(...lats) - 1.6;
  const maxLat = Math.max(...lats) + 1.6;
  let zoom = 4;
  while (zoom < 9) {
    const span = projectToWorld(maxLon, minLat, zoom).x - projectToWorld(minLon, minLat, zoom).x;
    if (span >= rectWidth * 1.05) break;
    zoom += 1;
  }
  const sw = projectToWorld(minLon, minLat, zoom);
  const ne = projectToWorld(maxLon, maxLat, zoom);
  const worldWidth = ne.x - sw.x;
  const worldHeight = sw.y - ne.y;
  // Fit both axes inside the rectangle. Fitting width alone crops the
  // northernmost and southernmost centres out of the poster.
  const scale = Math.min(rectWidth / worldWidth, rectHeight / worldHeight);
  const sourceWidth = rectWidth / scale;
  const sourceHeight = rectHeight / scale;
  const centreX = (sw.x + ne.x) / 2;
  const centreY = (sw.y + ne.y) / 2;
  return { zoom, scale, originX: centreX - sourceWidth / 2, originY: centreY - sourceHeight / 2 };
};

const projectPoint = (centre: FocusCentre, viewport: MapViewport, rectX: number, rectY: number): [number, number] => {
  const world = projectToWorld(centre.lon, centre.lat, viewport.zoom);
  return [rectX + (world.x - viewport.originX) * viewport.scale, rectY + (world.y - viewport.originY) * viewport.scale];
};

/** Loads slippy tiles for the viewport and warms them toward the card palette. */
const loadMapTiles = async (centres: FocusCentre[], rectWidth: number, rectHeight: number): Promise<LoadedMapTile[]> => {
  const viewport = computeViewport(centres, rectWidth, rectHeight);
  const firstTx = Math.max(0, Math.floor(viewport.originX / 256));
  const lastTx = Math.floor((viewport.originX + rectWidth / viewport.scale) / 256);
  const firstTy = Math.max(0, Math.floor(viewport.originY / 256));
  const lastTy = Math.floor((viewport.originY + rectHeight / viewport.scale) / 256);

  const loadOne = (tx: number, ty: number): Promise<LoadedMapTile | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = window.setTimeout(() => resolve(null), 8000);
      img.onload = () => {
        window.clearTimeout(timer);
        const warmed = document.createElement('canvas');
        warmed.width = 256;
        warmed.height = 256;
        const warmCtx = warmed.getContext('2d');
        if (!warmCtx) {
          resolve(null);
          return;
        }
        warmCtx.filter = 'sepia(0.45) saturate(0.55) contrast(1.05) brightness(0.99)';
        warmCtx.drawImage(img, 0, 0);
        resolve({ tx, ty, image: warmed });
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${viewport.zoom}/${ty}/${tx}`;
    });

  const jobs: Array<Promise<LoadedMapTile | null>> = [];
  for (let ty = firstTy; ty <= lastTy; ty += 1) {
    for (let tx = firstTx; tx <= lastTx; tx += 1) {
      jobs.push(loadOne(tx, ty));
    }
  }
  const settled = await Promise.allSettled(jobs);
  return settled.flatMap((result) => (result.status === 'fulfilled' && result.value ? [result.value] : []));
};

/* ---------- Card drawing ---------- */

interface ShareCardProps {
  data: YearInForecastingData;
  title: string;
  format: CardFormat;
}

/** Draws the card for one format. Exported for the download button in the page. */
export const drawShareCard = (
  canvas: HTMLCanvasElement,
  data: YearInForecastingData,
  title: string,
  format: CardFormat,
  mapTiles: LoadedMapTile[] = []
): void => {
  const { width: W, height: H } = CARD_DIMENSIONS[format];
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const u = H / 1920;
  const margin = 88;
  const contentWidth = W - margin * 2;

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);

  // Header band in warm ink, brand square holding the app cloud mark.
  const headerH = 112 * u;
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, headerH);
  const square = 72 * u;
  const squareX = margin;
  const squareY = (headerH - square) / 2;
  ctx.fillStyle = RUST;
  ctx.beginPath();
  ctx.roundRect(squareX, squareY, square, square, 20 * u);
  ctx.fill();
  ctx.save();
  ctx.translate(squareX + square / 2, squareY + square / 2);
  const cloudScale = (square * 0.6) / 24;
  ctx.scale(cloudScale, cloudScale);
  ctx.translate(-12, -12);
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 3.2;
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D('M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z'));
  ctx.restore();
  ctx.fillStyle = PAPER;
  ctx.font = `800 ${44 * u}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('GFC', squareX + square + 26 * u, headerH / 2 + 16 * u);
  ctx.font = `600 ${27 * u}px ui-monospace, monospace`;
  ctx.fillStyle = 'rgba(233, 223, 198, 0.75)';
  ctx.textAlign = 'right';
  ctx.fillText('YEAR IN FORECASTING', W - margin, headerH / 2 + 10 * u);
  ctx.textAlign = 'left';

  // Custom SHIFT strata wordmark with its misregistered rust layer.
  const wordmarkY = 176 * u;
  const wordmarkHeight = drawShiftWordmark(ctx, margin, wordmarkY, contentWidth, { ink: INK, ghost: RUST });

  // Fault channel. Empty by design: ticks and a hairline, no type in it.
  const faultY = wordmarkY + wordmarkHeight + 36 * u;
  ctx.fillStyle = RUST;
  ctx.fillRect(0, faultY, W, 26 * u);
  ctx.fillStyle = 'rgba(33, 26, 19, 0.8)';
  for (let tickX = 18 * u; tickX < W; tickX += 54 * u) {
    ctx.fillRect(tickX, faultY - 9 * u, 10 * u, 44 * u);
  }
  ctx.fillStyle = 'rgba(33, 26, 19, 0.45)';
  ctx.fillRect(0, faultY + 42 * u, W, 4 * u);

  // Forecaster title with a rust ghost offset behind the ink setting.
  const titleFirstBaseline = faultY + 136 * u;
  ctx.font = `600 ${30 * u}px ui-monospace, monospace`;
  ctx.fillStyle = RUST;
  ctx.fillText('2026 · YOUR FORECASTER TITLE', margin, titleFirstBaseline - 60 * u);
  ctx.font = `850 ${80 * u}px system-ui, sans-serif`;
  const titleLines = wrapLines(ctx, title, contentWidth - 60 * u);
  titleLines.forEach((line, index) => {
    ctx.fillStyle = 'rgba(180, 74, 42, 0.4)';
    ctx.fillText(line, margin + 12 * u, titleFirstBaseline + 12 * u + index * 90 * u);
  });
  titleLines.forEach((line, index) => {
    ctx.fillStyle = INK;
    ctx.fillText(line, margin, titleFirstBaseline + index * 90 * u);
  });
  const titleBottom = titleFirstBaseline + (titleLines.length - 1) * 90 * u + 24 * u;

  // Map block: real tiles with the focus track, or strata bands when sparse.
  const mapY = titleBottom + 48 * u;
  const mapH = 470 * u;
  const mapW = Math.min(contentWidth, 620 * u);
  const mapRect = { x: margin + (contentWidth - mapW) / 2, y: mapY, w: mapW, h: mapH };
  ctx.save();
  ctx.beginPath();
  ctx.rect(mapRect.x, mapRect.y, mapRect.w, mapRect.h);
  ctx.clip();
  if (data.focusCentres && data.focusCentres.length >= 2) {
    const centres = data.focusCentres;
    const viewport = computeViewport(centres, mapRect.w, mapRect.h);
    ctx.fillStyle = '#D9CDB0';
    ctx.fillRect(mapRect.x, mapRect.y, mapRect.w, mapRect.h);
    for (const tile of mapTiles) {
      const dx = mapRect.x + (tile.tx * 256 - viewport.originX) * viewport.scale;
      const dy = mapRect.y + (tile.ty * 256 - viewport.originY) * viewport.scale;
      ctx.drawImage(tile.image, dx, dy, 256 * viewport.scale, 256 * viewport.scale);
    }
    const points = centres.map((centre) => projectPoint(centre, viewport, mapRect.x, mapRect.y));
    ctx.beginPath();
    points.forEach(([px, py], index) => {
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = RUST;
    ctx.lineWidth = 6 * u;
    ctx.lineJoin = 'round';
    ctx.stroke();
    points.forEach(([px, py], index) => {
      ctx.beginPath();
      ctx.arc(px, py, 12 * u, 0, Math.PI * 2);
      ctx.fillStyle = PAPER;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, py, 7.5 * u, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
      const labelY = py + (index % 2 === 0 ? -22 * u : 34 * u);
      ctx.font = `700 ${24 * u}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(233, 223, 198, 0.9)';
      ctx.lineWidth = 6 * u;
      ctx.strokeText(centres[index].monthLabel, px, labelY);
      ctx.fillStyle = INK;
      ctx.fillText(centres[index].monthLabel, px, labelY);
      ctx.textAlign = 'left';
    });
    ctx.font = `500 ${17 * u}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(33, 26, 19, 0.65)';
    ctx.textAlign = 'right';
    ctx.fillText('© Esri · © OpenStreetMap contributors', mapRect.x + mapRect.w - 14 * u, mapRect.y + 24 * u);
    ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = INK;
    ctx.fillRect(mapRect.x, mapRect.y, mapRect.w, mapRect.h);
    ctx.fillStyle = RUST;
    ctx.fillRect(mapRect.x, mapRect.y, mapRect.w, mapH * 0.3);
    ctx.fillStyle = SAND;
    ctx.fillRect(mapRect.x + mapRect.w * 0.12, mapRect.y + mapH * 0.38, mapRect.w * 0.76, mapH * 0.16);
    ctx.fillStyle = MOSS;
    ctx.fillRect(mapRect.x, mapRect.y + mapH * 0.62, mapRect.w, mapH * 0.38);
    const activeMonths = data.forecastsByMonth
      .map((count, index) => (count > 0 ? MONTH_LABELS[index] : null))
      .filter(Boolean)
      .join(' · ');
    ctx.font = `850 ${54 * u}px system-ui, sans-serif`;
    ctx.fillStyle = PAPER;
    ctx.textAlign = 'center';
    ctx.fillText(activeMonths.toUpperCase(), mapRect.x + mapRect.w / 2, mapRect.y + mapH / 2 + 20 * u);
    ctx.textAlign = 'left';
  }
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3 * u;
  ctx.strokeRect(mapRect.x, mapRect.y, mapRect.w, mapRect.h);

  const captionY = mapY + mapH + 40 * u;
  ctx.font = `600 ${25 * u}px ui-monospace, monospace`;
  ctx.fillStyle = 'rgba(33, 26, 19, 0.7)';
  ctx.fillText(
    data.focusCentres ? 'MONTHLY FOCUS CENTRES, JOINED IN ORDER' : 'MONTHS WITH FORECASTS THIS YEAR',
    mapRect.x,
    captionY
  );

  // Stats row under a rust rule.
  const statsDividerY = captionY + 44 * u;
  ctx.fillStyle = RUST;
  ctx.fillRect(margin, statsDividerY, contentWidth, 4 * u);
  const stats: Array<{ value: number; label: string }> = [
    { value: data.forecasts, label: 'Forecasts made' },
    { value: data.forecastDays, label: 'Forecast days' },
    { value: data.longestStreakDays, label: 'Longest streak, days' },
  ];
  const columnWidth = contentWidth / stats.length;
  stats.forEach((stat, index) => {
    const x = margin + index * columnWidth;
    ctx.fillStyle = INK;
    ctx.font = `850 ${84 * u}px system-ui, sans-serif`;
    ctx.fillText(String(stat.value), x, statsDividerY + 88 * u);
    ctx.font = `600 ${24 * u}px ui-monospace, monospace`;
    ctx.fillStyle = 'rgba(33, 26, 19, 0.7)';
    wrapLines(ctx, stat.label.toUpperCase(), columnWidth - 28 * u).forEach((line, lineIndex) => {
      ctx.fillText(line, x, statsDividerY + (130 + lineIndex * 34) * u);
    });
  });
  let flowBottom = statsDividerY + 168 * u;

  // Hazard mix as three flat strata swatches, label under each.
  if (data.hazardMix) {
    const swatchY = flowBottom + 26 * u;
    const swatchH = 30 * u;
    const colors: Record<string, string> = { hail: SAND, wind: MOSS, tornado: RUST };
    let cursor = margin;
    for (const entry of data.hazardMix) {
      const segmentWidth = entry.share * contentWidth;
      ctx.fillStyle = colors[entry.hazard];
      ctx.fillRect(cursor, swatchY, segmentWidth, swatchH);
      ctx.font = `600 ${25 * u}px ui-monospace, monospace`;
      ctx.fillStyle = 'rgba(33, 26, 19, 0.8)';
      ctx.textAlign = 'center';
      ctx.fillText(`${capitalize(entry.hazard)} ${Math.round(entry.share * 100)}%`, cursor + segmentWidth / 2, swatchY + swatchH + 38 * u);
      ctx.textAlign = 'left';
      cursor += segmentWidth;
    }
    flowBottom = swatchY + swatchH + 52 * u;
  }

  if (data.bestGradedDay) {
    const chipText = `BEST GRADED DAY · ${data.bestGradedDay.dateLabel.toUpperCase()} · ${data.bestGradedDay.grade} · ${capitalize(data.bestGradedDay.hazard).toUpperCase()}`;
    ctx.font = `700 ${30 * u}px ui-monospace, monospace`;
    const chipWidth = ctx.measureText(chipText).width + 64 * u;
    const chipY = flowBottom + 22 * u;
    ctx.fillStyle = INK;
    ctx.fillRect(margin, chipY, chipWidth, 66 * u);
    ctx.fillStyle = PAPER;
    ctx.fillText(chipText, margin + 32 * u, chipY + 43 * u);
    flowBottom = chipY + 66 * u;
  }

  // Footer strip anchored to the bottom edge.
  const footerH = 190 * u;
  ctx.fillStyle = RUST;
  ctx.fillRect(0, H - footerH, W, footerH);
  ctx.fillStyle = PAPER;
  ctx.font = `850 ${64 * u}px system-ui, sans-serif`;
  ctx.fillText('gfcweather.com', margin, H - footerH + 88 * u);
  ctx.font = `600 ${24 * u}px ui-monospace, monospace`;
  ctx.fillStyle = 'rgba(233, 223, 198, 0.8)';
  ctx.fillText('GRAPHICAL FORECAST CREATOR · YEAR IN FORECASTING 2026', margin, H - footerH + 132 * u);
};

interface ShareCardCanvasProps extends ShareCardProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
}

export const ShareCardCanvas: React.FC<ShareCardCanvasProps> = ({ data, title, format, canvasRef }) => {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let cancelled = false;
    drawShareCard(canvas, data, title, format);
    if (data.focusCentres && data.focusCentres.length >= 2) {
      const { width, height } = CARD_DIMENSIONS[format];
      const u = height / 1920;
      void loadMapTiles(data.focusCentres, Math.min(width - 176, 620 * u), 470 * u).then((tiles) => {
        if (!cancelled) {
          drawShareCard(canvas, data, title, format, tiles);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [canvasRef, data, title, format]);

  const { width, height } = CARD_DIMENSIONS[format];
  return (
    <canvas
      ref={canvasRef}
      className="yif-card-canvas"
      width={width}
      height={height}
      role="img"
      aria-label={`Share card, ${format} size, ${width} by ${height}, with your Year in Forecasting title, counts, and focus map`}
    />
  );
};
