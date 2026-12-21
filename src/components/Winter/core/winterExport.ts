/**
 * Winter exports: JSON metadata, the standalone SVG map image, and the PNG
 * rendered from that SVG. Every export carries the unofficial forecast notice
 * so exported maps and files can never be mistaken for official guidance.
 */
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  WINTER_EXPORT_FORMAT,
  formatRange,
  formatWindowTime,
  getActiveWindow,
  getCanvasBounds,
  getCanvasShapes,
  kindLabel,
  modeLabel,
  normalizeHex,
} from './winterModel';
import type { WinterForecastDoc } from './winterTypes';

export const WINTER_UNOFFICIAL_NOTICE = 'UNOFFICIAL FORECAST — NOT FOR SAFETY DECISIONS';
export const WINTER_EXPORT_WIDTH = 1000;
export const WINTER_EXPORT_HEIGHT = 720;
export const WINTER_EXPORT_HEADER_HEIGHT = 70;
export const WINTER_EXPORT_MAP_HEIGHT = CANVAS_HEIGHT;
export const WINTER_EXPORT_NOTICE_HEIGHT = 50;
const WINTER_EXPORT_PNG_SCALE = 2;

// skipcq: JS-D1001
export const buildJsonExport = (doc: WinterForecastDoc): Record<string, unknown> => ({
  format: WINTER_EXPORT_FORMAT,
  version: 1,
  exportedAt: new Date().toISOString(),
  unofficialNotice: WINTER_UNOFFICIAL_NOTICE,
  title: doc.title,
  amountUnit: doc.amountUnit,
  activeWindowId: doc.activeWindowId,
  activeLayerId: doc.activeLayerId,
  windows: doc.windows,
  layers: doc.layers,
  areas: doc.areas,
  timeline: doc.timeline,
  discussion: doc.discussion,
});

// skipcq: JS-D1001
export const downloadBlob = (filename: string, blob: Blob): void => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
};

// skipcq: JS-D1001
export const downloadJsonExport = (doc: WinterForecastDoc): void => {
  const payload = buildJsonExport(doc);
  downloadBlob('winter-forecast.json', new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
};

/* ---------------- Standalone SVG export ---------------- */

const xmlEscape = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[character] as string));

// skipcq: JS-D1001
const truncateText = (value: string, max: number): string => (value.length > max ? `${value.slice(0, max - 3)}...` : value);

// skipcq: JS-D1001
export const buildLegendLines = (doc: WinterForecastDoc): Array<{ type: 'header' | 'category' | 'note'; text?: string; color?: string; label?: string; range?: string }> => {
  const lines: Array<{ type: 'header' | 'category' | 'note'; text?: string; color?: string; label?: string; range?: string }> = [];
  for (const layer of doc.layers.filter((item) => item.visible && item.categories.length > 0)) {
    const threshold = layer.threshold ? ` · ≥ ${layer.threshold}` : '';
    lines.push({ type: 'header', text: `${layer.name} (${kindLabel(layer)} · ${modeLabel(layer)}${threshold})` });
    for (const category of layer.categories) {
      lines.push({ type: 'category', color: normalizeHex(category.color, '#94a3b8'), label: category.label, range: formatRange(category, layer.mode, doc.amountUnit) });
    }
  }
  if (lines.length === 0) lines.push({ type: 'note', text: 'No visible categories yet' });
  return lines;
};

/**
 * Builds a standalone SVG of the active window's map plus a legend made from
 * the user's visible layer categories. The bottom notice bar is always drawn,
 * and every style is inline and scoped to #winter-export so the SVG works as
 * a data URL for PNG conversion.
 */
// @codescene(disable:"Complex Method", disable:"Large Method")
export const buildWinterExportSvg = (doc: WinterForecastDoc): string => {
  const window = getActiveWindow(doc);
  const windowLabel = window ? `${window.name} · ${formatWindowTime(window)}` : 'No time window selected';
  const shapes = getCanvasShapes(doc, doc.activeWindowId);
  const legendLines = buildLegendLines(doc);
  const lines = legendLines.length > 46
    ? [...legendLines.slice(0, 45), { type: 'note' as const, text: `+${legendLines.length - 45} more` }]
    : legendLines;
  const maxRows = 11;
  const cols = Math.max(1, Math.min(4, Math.ceil(lines.length / maxRows)));
  const rows = Math.ceil(lines.length / cols);
  const colWidth = 190;
  const boxWidth = cols * colWidth + 28;
  const rowHeight = 19;
  const boxHeight = 36 + rows * rowHeight + 10;
  const boxX = 22;
  const boxY = CANVAS_HEIGHT - 22 - boxHeight;
  const bounds = getCanvasBounds(doc, doc.activeWindowId);
  // skipcq: JS-D1001
  const formatLon = (value: number): string => `${Math.abs(Math.round(value))}°${value < 0 ? 'W' : 'E'}`;
  // skipcq: JS-D1001
  const formatLat = (value: number): string => `${Math.abs(Math.round(value))}°${value < 0 ? 'S' : 'N'}`;

  const gridLines: string[] = [];
  for (const fraction of [0.25, 0.5, 0.75]) {
    const x = fraction * CANVAS_WIDTH;
    const lon = bounds.west + fraction * (bounds.east - bounds.west);
    gridLines.push(`<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${CANVAS_HEIGHT}" stroke-dasharray="5 5"/>`);
    gridLines.push(`<text x="${x.toFixed(1)}" y="16" text-anchor="middle" font-size="11" font-weight="700" fill="#475569" stroke="#ffffff" stroke-width="3" paint-order="stroke">${formatLon(lon)}</text>`);
    const y = fraction * CANVAS_HEIGHT;
    const lat = bounds.north - fraction * (bounds.north - bounds.south);
    gridLines.push(`<line x1="0" y1="${y.toFixed(1)}" x2="${CANVAS_WIDTH}" y2="${y.toFixed(1)}" stroke-dasharray="5 5"/>`);
    gridLines.push(`<text x="6" y="${(y - 4).toFixed(1)}" font-size="11" font-weight="700" fill="#475569" stroke="#ffffff" stroke-width="3" paint-order="stroke">${formatLat(lat)}</text>`);
  }

  // skipcq: JS-D1001
  const ringsToPath = (rings: Array<Array<[number, number]>>): string => {
    const usable = rings.length > 0 ? rings : [[]];
    return usable.map((ring) => `M${ring.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')} Z`).join(' ');
  };

  const shapeMarkup = shapes.map((shape) => {
    const centroid = shape.points.reduce((acc, [x, y]) => [acc[0] + x / shape.points.length, acc[1] + y / shape.points.length] as [number, number], [0, 0] as [number, number]);
    return `<path d="${ringsToPath(shape.rings)}" fill="${shape.color}" fill-rule="evenodd" fill-opacity="0.62" stroke="rgba(15,23,42,0.55)" stroke-width="2"/>`
      + `<text x="${centroid[0].toFixed(1)}" y="${(centroid[1] + 4).toFixed(1)}" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a" stroke="#ffffff" stroke-width="4" stroke-linejoin="round" paint-order="stroke">${xmlEscape(shape.label)}</text>`;
  }).join('');

  let legend = `<rect x="${boxX}" y="${boxY}" width="${boxWidth}" height="${boxHeight}" rx="12" fill="#ffffff" fill-opacity="0.94" stroke="#cbd5e1"/>`;
  legend += `<text x="${boxX + 16}" y="${boxY + 22}" font-size="11" font-weight="700" letter-spacing="1.2" fill="#64748b">LEGEND</text>`;
  lines.forEach((line, index) => {
    const col = Math.floor(index / rows);
    const row = index % rows;
    const x = boxX + 16 + col * colWidth;
    const y = boxY + 36 + row * rowHeight + 10;
    if (line.type === 'header') {
      legend += `<text x="${x}" y="${y}" font-size="12" font-weight="700" fill="#0f172a">${xmlEscape(line.text)}</text>`;
    } else if (line.type === 'category') {
      legend += `<rect x="${x}" y="${y - 11}" width="18" height="13" rx="3" fill="${line.color}" stroke="rgba(15,23,42,0.28)"/>`;
      legend += `<text x="${x + 24}" y="${y}" font-size="12" fill="#334155">${xmlEscape(line.label)}</text>`;
      legend += `<text x="${x + colWidth - 12}" y="${y}" text-anchor="end" font-size="11" fill="#64748b">${xmlEscape(line.range)}</text>`;
    } else {
      legend += `<text x="${x}" y="${y}" font-size="12" fill="#64748b">${xmlEscape(line.text)}</text>`;
    }
  });

  const exportDate = new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const title = truncateText((doc.title || '').trim() || 'Untitled winter forecast', 56);
  const noticeY = WINTER_EXPORT_HEADER_HEIGHT + WINTER_EXPORT_MAP_HEIGHT;
  const noticeTextY = noticeY + WINTER_EXPORT_NOTICE_HEIGHT / 2 + 5;
  return `<svg xmlns="http://www.w3.org/2000/svg" id="winter-export" viewBox="0 0 ${WINTER_EXPORT_WIDTH} ${WINTER_EXPORT_HEIGHT}" width="${WINTER_EXPORT_WIDTH}" height="${WINTER_EXPORT_HEIGHT}" role="img" aria-label="Exported winter forecast map">
  <style>
    #winter-export text { font-family: Arial, Helvetica, sans-serif; }
  </style>
  <rect width="${WINTER_EXPORT_WIDTH}" height="${WINTER_EXPORT_HEIGHT}" fill="#ffffff"/>
  <text x="32" y="37" font-size="24" font-weight="700" fill="#0f172a">${xmlEscape(title)}</text>
  <text x="32" y="59" font-size="13" fill="#475569">${xmlEscape(truncateText(windowLabel, 86))}</text>
  <text x="968" y="35" text-anchor="end" font-size="15" font-weight="800" fill="#2563eb">GFC Winter</text>
  <text x="968" y="55" text-anchor="end" font-size="11" fill="#64748b">Forecaster's own call · ${xmlEscape(exportDate)}</text>
  <line x1="0" y1="70" x2="1000" y2="70" stroke="#e2e8f0" stroke-width="1"/>
  <g transform="translate(0,70)">
    <rect width="1000" height="${CANVAS_HEIGHT}" fill="#eef2f6"/>
    <g stroke="#d7dfe8" stroke-width="1">${gridLines.join('')}</g>
    <text x="992" y="${CANVAS_HEIGHT - 10}" text-anchor="end" font-size="11" fill="#64748b">Map extent ${xmlEscape(`${formatLon(bounds.west)}–${formatLon(bounds.east)}, ${formatLat(bounds.south)}–${formatLat(bounds.north)}`)}</text>
    ${shapeMarkup}
    ${legend}
  </g>
  <g class="winter-export-notice" data-unofficial-notice="true">
    <rect x="0" y="${noticeY}" width="${WINTER_EXPORT_WIDTH}" height="${WINTER_EXPORT_NOTICE_HEIGHT}" fill="#0f172a"/>
    <text x="${WINTER_EXPORT_WIDTH / 2}" y="${noticeTextY}" text-anchor="middle" font-size="14" font-weight="800" letter-spacing="1.4" fill="#ffffff">${xmlEscape(WINTER_UNOFFICIAL_NOTICE)}</text>
  </g>
</svg>`;
};

/** Downloads the standalone SVG map export. */
// skipcq: JS-D1001
export const downloadSvgExport = (doc: WinterForecastDoc): void => {
  downloadBlob(
    'winter-forecast-map.svg',
    new Blob([buildWinterExportSvg(doc)], { type: 'image/svg+xml;charset=utf-8' }),
  );
};

/** Renders the export SVG to a PNG blob in the browser, including the notice footer. */
export const renderWinterExportPng = (svg: string): Promise<Blob> => new Promise((resolve, reject) => {
  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    reject(new Error('Canvas unavailable'));
    return;
  }
  const image = new Image();
  image.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = WINTER_EXPORT_WIDTH * WINTER_EXPORT_PNG_SCALE;
      canvas.height = WINTER_EXPORT_HEIGHT * WINTER_EXPORT_PNG_SCALE;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG export failed'));
      }, 'image/png');
    } catch (error) {
      reject(error);
    }
  };
  image.onerror = () => reject(new Error('PNG export failed'));
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
});
