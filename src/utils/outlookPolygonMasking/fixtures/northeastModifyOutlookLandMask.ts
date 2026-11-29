import type { Polygon } from 'geojson';

/**
 * Severe-probability style outlook over Boston Harbor / South Shore straddling land and water.
 * Matches Sentry GFC-WEB-1C geo (Boston, US) and `modify-outlook` coastal edits.
 */
export const NORTHEAST_MODIFY_OUTLOOK_RING: Polygon['coordinates'][0] = [
  [-71.08, 42.28],
  [-70.82, 42.26],
  [-70.78, 42.48],
  [-70.95, 42.52],
  [-71.12, 42.38],
  [-71.08, 42.28],
];