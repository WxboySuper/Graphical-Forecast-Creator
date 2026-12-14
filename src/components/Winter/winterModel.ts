/**
 * Winter workspace model: user named time windows, snow and ice layers with
 * user defined categories, drawn polygons, storm timeline entries, and the
 * inline discussion draft. Pure data helpers live here so the workspace
 * components only own presentation and OpenLayers wiring.
 */
import type { Polygon } from 'geojson';

export type WinterHazard = 'Snow' | 'Ice';
export type WinterLayerStyle = 'Categorical' | 'Probabilistic';
export type WinterUnit = 'in' | 'cm';
export type WinterTool = 'select' | 'draw' | 'edit' | 'delete';

export interface WinterCategory {
  id: string;
  label: string;
  color: string;
  /** Stored in inches for amount layers, in percent for probabilistic layers. Null means open ended. */
  min: number | null;
  max: number | null;
}

export interface WinterLayer {
  id: string;
  name: string;
  hazard: WinterHazard;
  style: WinterLayerStyle;
  unit: 'amount' | 'percent';
  visible: boolean;
  categories: WinterCategory[];
}

export interface WinterWindow {
  id: string;
  name: string;
  kind: 'Period' | 'Event';
  startISO: string;
  endISO: string;
}

export interface WinterPolygon {
  id: string;
  windowId: string;
  layerId: string;
  categoryId: string;
  label: string;
  geometry: Polygon;
}

export interface WinterTimelineEntry {
  id: string;
  time: string;
  text: string;
  windowId: string | null;
}

export interface WinterState {
  units: WinterUnit;
  windows: WinterWindow[];
  layers: WinterLayer[];
  polygons: WinterPolygon[];
  timeline: WinterTimelineEntry[];
  discussion: string;
  activeWindowId: string | null;
  selectedLayerId: string | null;
  compareIds: string[];
  drawCategoryId: string | null;
}

/** A polygon paired with the layer and category that style it on the map. */
export interface ResolvedWinterPolygon {
  polygon: WinterPolygon;
  layer: WinterLayer;
  category: WinterCategory;
}

export const newWinterId = (prefix: string): string =>
  globalThis.crypto?.randomUUID?.() ?? `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const ring = (points: Array<[number, number]>): Polygon => ({
  type: 'Polygon',
  coordinates: [[...points, points[0]]],
});

/** The example storm used until the forecaster clears the local prototype data. */
export const exampleWinterState = (): WinterState => ({
  units: 'in',
  activeWindowId: 'w-overnight',
  selectedLayerId: 'snow',
  compareIds: ['w-overnight'],
  drawCategoryId: 'snow-3-6',
  discussion:
    '# Overnight snow, turning over Saturday\n\nSnow overspreads from the northwest this evening as the low deepens over the Ohio Valley. I expect the steadiest rates between 18:00 and midnight, with a lull near dawn before any lake response.\n\n## Where I am unsure\n\nThe rain snow line sits close to the interstate corridor. A degree warmer aloft and the southern counties go to a mix for a few hours. That is why the ice layer is drawn separately to the south, and why the overnight window and the morning window overlap on purpose.\n\nIf the band trains Saturday afternoon, lake totals get there fast and the map will need a redraw. I would rather say that now than pretend the first draw was final.',
  windows: [
    { id: 'w-overnight', name: 'Overnight snow', kind: 'Period', startISO: '2026-12-18T18:00:00', endISO: '2026-12-19T06:00:00' },
    { id: 'w-morning', name: 'Morning mix and ice', kind: 'Event', startISO: '2026-12-19T03:00:00', endISO: '2026-12-19T11:00:00' },
    { id: 'w-lake', name: 'Lake-effect band', kind: 'Event', startISO: '2026-12-19T15:00:00', endISO: '2026-12-20T02:00:00' },
  ],
  layers: [
    {
      id: 'snow', name: 'Snow totals', hazard: 'Snow', style: 'Categorical', unit: 'amount', visible: true,
      categories: [
        { id: 'snow-dust', label: 'Dusting', color: '#dbeafe', min: null, max: 1 },
        { id: 'snow-1-3', label: '1 to 3', color: '#93c5fd', min: 1, max: 3 },
        { id: 'snow-3-6', label: '3 to 6', color: '#3b82f6', min: 3, max: 6 },
        { id: 'snow-6-10', label: '6 to 10', color: '#1d4ed8', min: 6, max: 10 },
        { id: 'snow-10p', label: '10 or more', color: '#3730a3', min: 10, max: null },
      ],
    },
    {
      id: 'snowprob', name: 'Chance of 4 inches or more', hazard: 'Snow', style: 'Probabilistic', unit: 'percent', visible: true,
      categories: [
        { id: 'sp-70', label: '70 percent region', color: '#93c5fd', min: 70, max: 100 },
        { id: 'sp-40', label: '40 percent region', color: '#3b82f6', min: 40, max: 70 },
        { id: 'sp-10', label: '10 percent region', color: '#1e40af', min: 10, max: 40 },
      ],
    },
    {
      id: 'ice', name: 'Ice accretion', hazard: 'Ice', style: 'Categorical', unit: 'amount', visible: true,
      categories: [
        { id: 'ice-trace', label: 'Trace', color: '#fbcfe8', min: null, max: 0.05 },
        { id: 'ice-light', label: 'Light glaze', color: '#f472b6', min: 0.05, max: 0.15 },
        { id: 'ice-mod', label: 'Moderate', color: '#db2777', min: 0.15, max: 0.25 },
        { id: 'ice-heavy', label: 'Heavy', color: '#9d174d', min: 0.25, max: null },
      ],
    },
    {
      id: 'iceprob', name: 'Chance of quarter inch ice', hazard: 'Ice', style: 'Probabilistic', unit: 'percent', visible: true,
      categories: [
        { id: 'ip-60', label: '60 percent region', color: '#f9a8d4', min: 60, max: 100 },
        { id: 'ip-30', label: '30 percent region', color: '#db2777', min: 30, max: 60 },
      ],
    },
  ],
  polygons: [
    {
      id: 'p-snow-north', windowId: 'w-overnight', layerId: 'snow', categoryId: 'snow-3-6', label: 'Northern snows',
      geometry: ring([[-99, 47.5], [-92, 48.5], [-86, 47], [-84, 45.5], [-88, 43.5], [-96, 43], [-99, 45]]),
    },
    {
      id: 'p-snowprob-core', windowId: 'w-overnight', layerId: 'snowprob', categoryId: 'sp-70', label: 'Best chance band',
      geometry: ring([[-96, 47], [-90, 47.5], [-87, 46], [-89, 44.5], [-95, 44.5]]),
    },
    {
      id: 'p-ice-south', windowId: 'w-overnight', layerId: 'ice', categoryId: 'ice-light', label: 'Glaze to the south',
      geometry: ring([[-93, 38.5], [-86, 38], [-82, 37], [-84, 35.5], [-92, 36.5]]),
    },
    {
      id: 'p-ice-core', windowId: 'w-morning', layerId: 'ice', categoryId: 'ice-mod', label: 'Ice core',
      geometry: ring([[-91, 39.5], [-85, 39], [-82.5, 37.5], [-85.5, 36], [-91, 37]]),
    },
    {
      id: 'p-iceprob-core', windowId: 'w-morning', layerId: 'iceprob', categoryId: 'ip-60', label: 'High ice chance',
      geometry: ring([[-89, 38.8], [-84, 38.2], [-83.5, 36.8], [-87, 36.5]]),
    },
    {
      id: 'p-snow-mix', windowId: 'w-morning', layerId: 'snow', categoryId: 'snow-1-3', label: 'Mix pulls north',
      geometry: ring([[-98, 46.5], [-91, 47], [-87, 45.8], [-90, 44], [-97, 44]]),
    },
    {
      id: 'p-lake-band', windowId: 'w-lake', layerId: 'snow', categoryId: 'snow-6-10', label: 'Lake band',
      geometry: ring([[-87.5, 44.5], [-85, 45.2], [-83.8, 42.8], [-85.2, 41.6], [-87, 42.8]]),
    },
    {
      id: 'p-lake-feeder', windowId: 'w-lake', layerId: 'snowprob', categoryId: 'sp-40', label: 'Feeder band chance',
      geometry: ring([[-89, 43.5], [-86.5, 44], [-85.8, 42], [-87.5, 41.8]]),
    },
  ],
  timeline: [
    { id: 't-open', time: 'Fri 18:00', text: 'Window opens. Snow overspreading from the northwest.', windowId: 'w-overnight' },
    { id: 't-mix', time: 'Sat 03:30', text: 'Sleet mixing in along and south of the corridor.', windowId: 'w-morning' },
    { id: 't-lake', time: 'Sat 16:45', text: 'Lake band training. Rates climbing east of the lake.', windowId: 'w-lake' },
  ],
});

/** The first visit state: no windows, layers, or polygons, and no preset products. */
export const blankWinterState = (units: WinterUnit = 'in'): WinterState => ({
  units,
  windows: [],
  layers: [],
  polygons: [],
  timeline: [],
  discussion: '',
  activeWindowId: null,
  selectedLayerId: null,
  compareIds: [],
  drawCategoryId: null,
});

/** Starter content for the create first window action on the empty map. */
export const starterWinterState = (units: WinterUnit = 'in'): WinterState => {
  const windowId = newWinterId('w');
  const layerId = newWinterId('l');
  const catIds = [newWinterId('c'), newWinterId('c'), newWinterId('c')];
  return {
    units,
    windows: [{ id: windowId, name: 'My first window', kind: 'Period', startISO: '2026-12-19T12:00:00', endISO: '2026-12-19T20:00:00' }],
    layers: [{
      id: layerId, name: 'Snow totals', hazard: 'Snow', style: 'Categorical', unit: 'amount', visible: true,
      categories: [
        { id: catIds[0], label: '1 to 3', color: '#93c5fd', min: 1, max: 3 },
        { id: catIds[1], label: '3 to 6', color: '#3b82f6', min: 3, max: 6 },
        { id: catIds[2], label: '6 or more', color: '#1d4ed8', min: 6, max: null },
      ],
    }],
    polygons: [],
    timeline: [],
    discussion: '',
    activeWindowId: windowId,
    selectedLayerId: layerId,
    compareIds: [windowId],
    drawCategoryId: catIds[1],
  };
};

export const findWindow = (state: WinterState, id: string | null): WinterWindow | undefined =>
  state.windows.find((w) => w.id === id);

export const findLayer = (state: WinterState, id: string | null): WinterLayer | undefined =>
  state.layers.find((l) => l.id === id);

export const findCategory = (layer: WinterLayer | undefined, id: string | null): WinterCategory | undefined =>
  layer?.categories.find((c) => c.id === id);

/** Resolves the polygons one window should draw, in layer stack order. */
export const resolveWindowPolygons = (state: WinterState, windowId: string): ResolvedWinterPolygon[] => {
  const resolved: ResolvedWinterPolygon[] = [];
  for (const layer of state.layers) {
    if (!layer.visible) continue;
    for (const polygon of state.polygons) {
      if (polygon.windowId !== windowId || polygon.layerId !== layer.id) continue;
      const category = findCategory(layer, polygon.categoryId) ?? layer.categories[0];
      if (category) resolved.push({ polygon, layer, category });
    }
  }
  return resolved;
};

export const formatWindowTime = (iso: string): string => {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return date.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
};

/** Converts a stored amount into the units the forecaster picked. Stored values stay in inches. */
export const displayAmount = (layer: WinterLayer, value: number | null, units: WinterUnit): number | '' => {
  if (value == null) return '';
  if (layer.unit === 'amount' && units === 'cm') return Math.round(value * 2.54 * 10) / 10;
  return value;
};

/** Converts an entered amount back into the stored unit. */
export const storeAmount = (layer: WinterLayer, value: string, units: WinterUnit): number | null => {
  if (value.trim() === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  if (layer.unit === 'amount' && units === 'cm') return Math.round((parsed / 2.54) * 100) / 100;
  return parsed;
};

export const unitSuffix = (layer: WinterLayer, units: WinterUnit): string => {
  if (layer.unit === 'percent') return '%';
  return units === 'cm' ? ' cm' : ' in';
};

/** Human range label for a category, honoring open ended ranges and the unit setting. */
export const formatCategoryRange = (layer: WinterLayer, category: WinterCategory, units: WinterUnit): string => {
  const suffix = unitSuffix(layer, units);
  const from = category.min == null ? '' : `${displayAmount(layer, category.min, units)}${suffix}`;
  const to = category.max == null ? '' : `${displayAmount(layer, category.max, units)}${suffix}`;
  if (from && to) return `${from} to ${to}`;
  if (from) return `${from} or more`;
  if (to) return `Up to ${to}`;
  return 'Any amount';
};

const XML_ENTITIES: Record<string, string> = {
  '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
};

const escXml = (value: string): string =>
  value.replace(/[<>&"']/g, (c) => XML_ENTITIES[c] ?? c);

const BOUNDS: [number, number, number, number] = [-125, 24, -66, 50]; // west, south, east, north in degrees

/**
 * Builds a standalone SVG map image for the active window: projected polygons
 * plus a legend taken from the selected layer categories.
 */
export const buildWinterExportSvg = (state: WinterState): string | null => {
  const active = findWindow(state, state.activeWindowId);
  const legendLayer = findLayer(state, state.selectedLayerId);
  if (!active) return null;
  const [west, south, east, north] = BOUNDS;
  const project = (lon: number, lat: number): [number, number] => [
    ((lon - west) / (east - west)) * 960 + 20,
    600 - ((lat - south) / (north - south)) * 560 - 20,
  ];
  const polygons = resolveWindowPolygons(state, active.id)
    .map(({ polygon, category }) => {
      const ringPoints = polygon.geometry.coordinates[0] ?? [];
      const points = ringPoints.map(([lon, lat]) => project(lon, lat).join(',')).join(' ');
      const centroid = ringPoints.reduce<[number, number]>(
        (acc, [lon, lat]) => [acc[0] + lon / ringPoints.length, acc[1] + lat / ringPoints.length],
        [0, 0],
      );
      const [cx, cy] = project(centroid[0], centroid[1]);
      return `<polygon points="${points}" fill="${escXml(category.color)}" fill-opacity="0.55" stroke="${escXml(category.color)}" stroke-width="2.5"/>`
        + `<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" font-family="sans-serif" font-size="15" font-weight="700" fill="#0f172a" text-anchor="middle">${escXml(polygon.label)}</text>`;
    })
    .join('');
  const legendRows = (legendLayer?.categories ?? [])
    .map((category, index) => {
      const y = 648 + index * 28;
      return `<rect x="34" y="${y}" width="20" height="20" fill="${escXml(category.color)}" stroke="rgba(0,0,0,.3)"/>`
        + `<text x="64" y="${y + 16}" font-family="sans-serif" font-size="15" fill="#212529">${escXml(`${category.label} · ${formatCategoryRange(legendLayer as WinterLayer, category, state.units)}`)}</text>`;
    })
    .join('');
  const legendHeight = 620 + ((legendLayer?.categories.length ?? 0) * 28 + 40);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${legendHeight}" viewBox="0 0 1000 ${legendHeight}">`
    + '<rect width="1000" height="620" fill="#bcd7ea"/>'
    + '<rect x="20" y="20" width="960" height="560" fill="#e8ece7"/>'
    + polygons
    + `<text x="34" y="42" font-family="sans-serif" font-size="20" font-weight="700" fill="#0f172a">${escXml(`${active.name} · ${formatWindowTime(active.startISO)} to ${formatWindowTime(active.endISO)}`)}</text>`
    + '<rect x="0" y="620" width="1000" height="200" fill="#ffffff"/>'
    + `<text x="34" y="640" font-family="sans-serif" font-size="16" font-weight="700" fill="#212529">${escXml(legendLayer ? legendLayer.name : 'Legend')}</text>`
    + legendRows
    + '</svg>';
};

/** Narrows imported JSON to a usable Winter state, or null when the shape is wrong. */
export const parseWinterImport = (data: unknown): WinterState | null => {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (!Array.isArray(record.windows) || !Array.isArray(record.layers) || !Array.isArray(record.polygons)) return null;
  const base = exampleWinterState();
  const state: WinterState = {
   ...base,
    units: record.units === 'cm' ? 'cm' : 'in',
    windows: record.windows as WinterState['windows'],
    layers: record.layers as WinterState['layers'],
    polygons: record.polygons as WinterState['polygons'],
    timeline: Array.isArray(record.timeline) ? (record.timeline as WinterState['timeline']) : [],
    discussion: typeof record.discussion === 'string' ? record.discussion : '',
  };
  state.activeWindowId = state.windows[0]?.id ?? null;
  state.selectedLayerId = state.layers[0]?.id ?? null;
  state.drawCategoryId = state.layers[0]?.categories[0]?.id ?? null;
  state.compareIds = state.activeWindowId ? [state.activeWindowId] : [];
  return state;
};
