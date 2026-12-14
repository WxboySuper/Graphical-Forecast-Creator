/**
 * Winter exports: a PNG of the map with a legend built from the forecaster's own
 * categories, and a JSON copy of the whole forecast. The image is composed from
 * the map's rendered canvases, so it shows exactly what is on screen.
 */
import type OLMap from 'ol/Map';
import {
  formatCategoryRange,
  visibleShapesForWindow,
  type WinterForecast,
  type WinterWindow,
} from './winterModel';

export interface WinterLegendRow {
  layer: string;
  label: string;
  color: string;
  range: string;
}

/** One legend row per category of every shown layer, in layer order. */
export const buildWinterLegend = (forecast: WinterForecast): WinterLegendRow[] =>
  forecast.layers
    .filter((layer) => layer.visible)
    .flatMap((layer) =>
      layer.categories.map((category) => ({
        layer: layer.name,
        label: category.label,
        color: category.color,
        range: formatCategoryRange(category, layer, forecast.units),
      })),
    );

const waitForRender = (map: OLMap): Promise<void> =>
  new Promise((resolve) => {
    map.once('rendercomplete', () => resolve());
    map.renderSync();
  });

const LEGEND_ROW_HEIGHT = 22;
const LEGEND_PADDING = 16;

/** Draws the legend into a white box along the bottom of the image. */
const drawLegend = (ctx: CanvasRenderingContext2D, rows: WinterLegendRow[], width: number, height: number, scale: number): void => {
  if (rows.length === 0) return;
  const rowHeight = LEGEND_ROW_HEIGHT * scale;
  const boxHeight = rows.length * rowHeight + LEGEND_PADDING * scale * 2;
  const boxWidth = Math.min(width - 24 * scale, 360 * scale);
  const x = 12 * scale;
  const y = height - boxHeight - 12 * scale;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.fillRect(x, y, boxWidth, boxHeight);
  ctx.strokeStyle = '#dee2e6';
  ctx.strokeRect(x, y, boxWidth, boxHeight);
  ctx.font = `${12 * scale}px sans-serif`;
  ctx.textBaseline = 'middle';
  rows.forEach((row, index) => {
    const cy = y + LEGEND_PADDING * scale + index * rowHeight + rowHeight / 2;
    ctx.fillStyle = row.color;
    ctx.fillRect(x + 10 * scale, cy - 6 * scale, 12 * scale, 12 * scale);
    ctx.fillStyle = '#212529';
    ctx.fillText(`${row.layer}: ${row.label}`, x + 30 * scale, cy);
    ctx.fillStyle = '#5c636a';
    ctx.textAlign = 'right';
    ctx.fillText(row.range, x + boxWidth - 10 * scale, cy);
    ctx.textAlign = 'left';
  });
};

/** Renders the map as it looks now, with the legend and the window name, and returns a PNG. */
export const exportWinterMapPng = async (map: OLMap, forecast: WinterForecast, activeWindow: WinterWindow | null): Promise<Blob> => {
  await waitForRender(map);
  const size = map.getSize() ?? [800, 600];
  const scale = typeof globalThis.devicePixelRatio === 'number' && globalThis.devicePixelRatio > 1 ? 2 : 1;
  const canvas = document.createElement('canvas');
  canvas.width = size[0] * scale;
  canvas.height = size[1] * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available for export.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const viewport: HTMLElement | undefined = map.getViewport() ?? undefined;
  const layerCanvases = viewport ? Array.from(viewport.querySelectorAll<HTMLCanvasElement>('canvas')) : [];
  layerCanvases.forEach((layerCanvas) => {
    const opacity = Number(layerCanvas.parentElement?.style.opacity || '1');
    ctx.globalAlpha = Number.isFinite(opacity) ? opacity : 1;
    ctx.drawImage(layerCanvas, 0, 0, canvas.width, canvas.height);
  });
  ctx.globalAlpha = 1;
  if (activeWindow) {
    const shapeCount = visibleShapesForWindow(forecast, activeWindow.id).length;
    ctx.fillStyle = '#212529';
    ctx.font = `600 ${14 * scale}px sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(`${activeWindow.name} · ${activeWindow.startHour}–${activeWindow.endHour} h · ${shapeCount} shapes`, 12 * scale, 12 * scale);
  }
  ctx.fillStyle = '#b45309';
  ctx.font = `600 ${11 * scale}px sans-serif`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'right';
  ctx.fillText('UNOFFICIAL · NOT FOR SAFETY DECISIONS', canvas.width - 12 * scale, 12 * scale);
  ctx.textAlign = 'left';
  drawLegend(ctx, buildWinterLegend(forecast), canvas.width, canvas.height, scale);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be created.'))), 'image/png');
  });
};

/** The full forecast as pretty JSON, the same shape the import accepts. */
export const winterForecastJson = (forecast: WinterForecast): string => JSON.stringify(forecast, null, 2);
