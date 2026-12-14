/**
 * GFC brand constants and the cloud mark from the right half of
 * `marketing/src/assets/brand-lockup.png`, redrawn as a vector outline so the same stroke
 * works at chrome size, in the scene header, and at card size on the canvas export.
 */

export const GFC_BRAND = {
  name: 'Graphical Forecast Creator',
  shortName: 'GFC',
  site: 'gfcweather.com',
} as const;

/** Cloud mark viewBox; the path is stroke-only, so it stays crisp at any size. */
export const CLOUD_MARK_VIEWBOX = { x: -4, y: -4, width: 160, height: 122 } as const;

export const CLOUD_MARK_STROKE_WIDTH = 13;

/** Centre-line outline of the GFC cloud mark in its 160x122 viewBox. */
export const CLOUD_MARK_PATH =
  'M 46 104 H 116 C 132 104 143.5 92 143.5 74 C 143.5 58 132 43.5 116 43 C 108 42.5 102 46 98 52 C 92 26 74 10.5 56 10.5 C 30 10.5 10.5 32 10.5 60 C 10.5 84 24 104 46 104 Z';

/** Palette shared by the stage, the map world, and the canvas card. */
export const YIF_COLORS = {
  bg: '#081522',
  bgDeep: '#050f1a',
  bgLift: '#0e2033',
  ink: '#eef3f5',
  inkSoft: '#a9bcc4',
  inkFaint: '#7b93a1',
  cyan: '#7dd3fc',
  blue: '#60a5fa',
  brandBlue: '#2563eb',
  land: '#112a42',
  landOutside: '#0c2034',
  countryLine: 'rgba(125, 211, 252, 0.22)',
  stateLine: 'rgba(147, 197, 253, 0.36)',
  lake: '#0a1c2e',
  trail: '#7dd3fc',
  trailGlow: 'rgba(125, 211, 252, 0.35)',
  cardWarm: '#f8e7c4',
  cardMuted: '#9fb8c6',
} as const;

/** Hazard colours follow the app's existing verification legend: hail green, wind blue, tornado violet. */
export const HAZARD_COLORS = {
  hail: '#4ade80',
  wind: '#60a5fa',
  tornado: '#a78bfa',
} as const;
