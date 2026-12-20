/**
 * GFC brand constants, the top-bar cloud mark geometry, and the SHIFT 2026 palette.
 *
 * The logo is the same lucide `Cloud` outline used by `BrandSection` in
 * `src/components/Layout/NavbarSections.tsx`, set inside a rounded square cut to match
 * `.app-navbar__brandMark`. The canvas renderer draws the lucide path below; the DOM renders
 * the lucide icon component directly.
 *
 * Palette: "Offset Press" — two misregistered ink plates (hot magenta and acid lime) on warm
 * bone paper with aubergine ink. It belongs to SHIFT 2026's fault-and-slip idea and is not a
 * navy/cyan wash.
 */

export const GFC_BRAND = {
  name: 'Graphical Forecast Creator',
  shortName: 'GFC',
  site: 'gfcweather.com',
} as const;

/** Lucide `Cloud` icon viewBox (lucide-react 1.87.0, 24x24 grid). */
export const CLOUD_MARK_VIEWBOX = { x: 0, y: 0, width: 24, height: 24 } as const;

export const CLOUD_MARK_STROKE_WIDTH = 2;

/** Lucide `Cloud` path data, kept in sync with the icon component used in the DOM. */
export const CLOUD_MARK_PATH = 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9';

/** Palette shared by the stage, the map world, and the canvas card. */
export const YIF_COLORS = {
  paper: '#efe5d3',
  paperDeep: '#e1d2b7',
  paperLift: '#f7f0e3',
  ink: '#231426',
  inkSoft: '#5a465b',
  inkFaint: '#7d687c',
  magenta: '#e82e82',
  magentaDeep: '#b3185e',
  lime: '#c9e63c',
  limeDeep: '#7c9612',
  plum: '#2a1730',
  plumLift: '#3a2042',
  bone: '#f8f2e7',
  land: '#e4d6bd',
  landOutside: '#efe5d3',
  countryLine: 'rgba(35, 20, 38, 0.24)',
  stateLine: 'rgba(35, 20, 38, 0.4)',
  lake: '#efe5d3',
  trail: '#e82e82',
  cardMuted: '#6a566a',
} as const;

/** Hazard colours: emerald hail, magenta wind, violet tornado. No blue. */
export const HAZARD_COLORS = {
  hail: '#2f9e68',
  wind: '#e82e82',
  tornado: '#7a55d6',
} as const;
