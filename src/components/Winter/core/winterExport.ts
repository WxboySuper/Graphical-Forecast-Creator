/**
 * Winter JSON export: metadata and download helpers. JSON exports carry the
 * unofficial forecast notice; map-image captures reuse the shared export
 * pipeline, which draws the on-map unofficial badge as an overlay.
 */
import { WINTER_EXPORT_FORMAT } from './winterModel';
import type { WinterForecastDoc } from './winterTypes';

export const WINTER_UNOFFICIAL_NOTICE = 'UNOFFICIAL FORECAST — NOT FOR SAFETY DECISIONS';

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
