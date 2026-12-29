/**
 * Winter workspace model helpers: sample data, geometry conversion between
 * canvas coordinates and EPSG:4326 polygons, display formatting, legend and
 * shape selection, and JSON sanitization.
 */
import type { Polygon, Position } from 'geojson';
import type { WinterAmountUnit } from '../../../types/winter';
import { MAX_WINTER_NAME_LENGTH, MAX_WINTER_TIMELINE_DETAIL_LENGTH } from '../../../utils/winterValidation';
import type {
  WinterArea,
  WinterCategory,
  WinterForecastDoc,
  WinterLayer,
  WinterLayerMode,
  WinterTimelineEntry,
  WinterWindow,
} from './winterTypes';

export const WINTER_EXPORT_FORMAT = 'gfc-winter-forecast';

/**
 * Geographic frame of the export and compare canvas, and of the sample storm's
 * canvas points. Exports and the compare view widen it to include every visible area.
 */
export const WINTER_CANVAS_FRAME = { west: -103, south: 37, east: -84, north: 48 } as const;
/** Continental US: the map opens here when the forecast has no areas yet. */
export const WINTER_OPENING_VIEW = { west: -125, south: 24, east: -66, north: 50 } as const;
/** Margin, in degrees, added around existing areas when the map opens on them. */
const OPENING_AREA_MARGIN_DEG = 1;
export const CANVAS_WIDTH = 1000;
export const CANVAS_HEIGHT = 600;

// skipcq: JS-D1001
export const newId = (prefix: string): string =>
  `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;

// skipcq: JS-D1001
export const normalizeHex = (value: unknown, fallback: string): string => {
  let color = String(value ?? '').trim();
  if (/^#[0-9a-f]{3}$/i.test(color)) color = `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`;
  return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
};

// skipcq: JS-D1001
export const hexToRgba = (hex: string, alpha: number): string => {
  const normalized = normalizeHex(hex, '#38bdf8');
  const red = parseInt(normalized.slice(1, 3), 16);
  const green = parseInt(normalized.slice(3, 5), 16);
  const blue = parseInt(normalized.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
};

// skipcq: JS-D1001
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export interface CanvasBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

// skipcq: JS-D1001
export const canvasToLonLat = ([x, y]: readonly [number, number], bounds: CanvasBounds = WINTER_CANVAS_FRAME): [number, number] => [
  bounds.west + (x / CANVAS_WIDTH) * (bounds.east - bounds.west),
  bounds.north - (y / CANVAS_HEIGHT) * (bounds.north - bounds.south),
];

/** Maps a longitude/latitude position into the export canvas for the given bounds. */
// skipcq: JS-D1001
export const lonLatToCanvas = ([lon, lat]: readonly [number, number], bounds: CanvasBounds = WINTER_CANVAS_FRAME): [number, number] => [
  ((lon - bounds.west) / (bounds.east - bounds.west)) * CANVAS_WIDTH,
  ((bounds.north - lat) / (bounds.north - bounds.south)) * CANVAS_HEIGHT,
];

/** Converts a drawn ring into a valid geographic polygon, or null when it has fewer than three distinct points. */
// skipcq: JS-D1001
export const polygonFromCanvas = (points: ReadonlyArray<readonly [number, number]>, bounds: CanvasBounds = WINTER_CANVAS_FRAME): Polygon | null => {
  const distinct = new Set(points.map((point) => `${point[0]},${point[1]}`));
  if (points.length < 3 || distinct.size < 3) return null;
  const ring = points.map((point) => canvasToLonLat(point, bounds));
  ring.push(ring[0]);
  return { type: 'Polygon', coordinates: [ring] };
};

// skipcq: JS-D1001
const canvasPointsForRing = (ring: Position[], bounds: CanvasBounds): Array<[number, number]> => {
  const vertices = ring.length > 1 ? ring.slice(0, -1) : ring;
  return vertices.map((position) => lonLatToCanvas([position[0], position[1]], bounds));
};

// skipcq: JS-D1001
const canvasRingsForArea = (area: WinterArea, bounds: CanvasBounds): Array<Array<[number, number]>> =>
  area.geometry.coordinates.map((ring) => canvasPointsForRing(ring, bounds));

// skipcq: JS-D1001
export const canvasPointsForArea = (area: WinterArea, bounds: CanvasBounds = WINTER_CANVAS_FRAME): Array<[number, number]> =>
  canvasPointsForRing(area.geometry.coordinates?.[0] ?? [], bounds);

/** Areas that count toward the opening frame: the active window (plus unwindowed areas) on visible layers. */
const openingAreas = (doc: WinterForecastDoc, windowId: string | null): WinterArea[] => {
  const visibleLayerIds = new Set(doc.layers.filter((layer) => layer.visible).map((layer) => layer.id));
  return doc.areas.filter((area) =>
    (area.windowId === null || area.windowId === windowId) && visibleLayerIds.has(area.layerId));
};

/** True when the active window has at least one visible area to frame the map on. */
export const hasWinterOpeningAreas = (doc: WinterForecastDoc, windowId: string | null): boolean =>
  openingAreas(doc, windowId).length > 0;

/**
 * Opening frame for the Winter map: the continental US, or the extent of the active
 * window's visible areas plus a margin when there are any. The map is not limited to it.
 */
export const getWinterOpeningBounds = (doc: WinterForecastDoc, windowId: string | null): CanvasBounds => {
  const extent = { west: Infinity, south: Infinity, east: -Infinity, north: -Infinity };
  for (const area of openingAreas(doc, windowId)) {
    for (const ring of area.geometry.coordinates ?? []) {
      for (const position of ring) {
        extent.west = Math.min(extent.west, position[0]);
        extent.east = Math.max(extent.east, position[0]);
        extent.south = Math.min(extent.south, position[1]);
        extent.north = Math.max(extent.north, position[1]);
      }
    }
  }
  if (!Number.isFinite(extent.west)) return { ...WINTER_OPENING_VIEW };
  return {
    west: clamp(extent.west - OPENING_AREA_MARGIN_DEG, -180, 180),
    south: clamp(extent.south - OPENING_AREA_MARGIN_DEG, -85, 85),
    east: clamp(extent.east + OPENING_AREA_MARGIN_DEG, -180, 180),
    north: clamp(extent.north + OPENING_AREA_MARGIN_DEG, -85, 85),
  };
};

/** Computes the export bounds as the canvas frame expanded to include every visible area in the window. */
// @codescene(disable:"Bumpy Road Ahead")
export const getCanvasBounds = (doc: WinterForecastDoc, windowId: string | null): CanvasBounds => {
  const bounds: CanvasBounds = { ...WINTER_CANVAS_FRAME };
  const visibleLayerIds = new Set(doc.layers.filter((layer) => layer.visible).map((layer) => layer.id));
  for (const area of doc.areas) {
    if (area.windowId !== null && area.windowId !== windowId) continue;
    if (!visibleLayerIds.has(area.layerId)) continue;
    for (const ring of area.geometry.coordinates ?? []) {
      for (const position of ring) {
        bounds.west = Math.min(bounds.west, position[0]);
        bounds.east = Math.max(bounds.east, position[0]);
        bounds.south = Math.min(bounds.south, position[1]);
        bounds.north = Math.max(bounds.north, position[1]);
      }
    }
  }
  return bounds;
};

// skipcq: JS-D1001
// @codescene(disable:"Complex Method", disable:"Complex Conditional")
// skipcq: JS-D1001
export const isValidPolygon = (geometry: unknown): geometry is Polygon => {
  if (!geometry || typeof geometry !== 'object') return false;
  const candidate = geometry as Polygon;
  if (candidate.type !== 'Polygon' || !Array.isArray(candidate.coordinates) || !candidate.coordinates.length) return false;
  const rings = candidate.coordinates;
  return rings.every((ring) => Array.isArray(ring) && ring.length >= 4 && ring.every((position) =>
    Array.isArray(position)
    && position.length >= 2
    && Number.isFinite(position[0])
    && Number.isFinite(position[1])
    && Math.abs(position[0]) <= 180
    && Math.abs(position[1]) <= 90)
    && ring[0][0] === ring[ring.length - 1][0]
    && ring[0][1] === ring[ring.length - 1][1]);
};

// skipcq: JS-D1001
// @codescene(disable:"Complex Conditional")
// skipcq: JS-D1001
export const formatNum = (value: number | null | undefined): string => {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return String(Math.round(value * 1000) / 1000);
};

const CM_PER_INCH = 2.54;
/** Rounds converted amounts to 10 significant digits so a round trip returns the typed value. */
const roundConvertedAmount = (value: number): number => Number(value.toPrecision(10));

/**
 * Converts one categorical amount to the other unit so the physical value stays the same.
 * Null (open bound) stays null. Probability values never go through this.
 */
export const convertAmount = (value: number | null, from: WinterAmountUnit, to: WinterAmountUnit): number | null => {
  if (value === null || from === to) return value;
  return roundConvertedAmount(to === 'centimeters' ? value * CM_PER_INCH : value / CM_PER_INCH);
};

/** Exactly a number plus a known amount unit, with an optional leading comparison sign. */
const AMOUNT_THRESHOLD_LABEL = /^(?:(<=|>=|[<>≤≥])\s*)?(\d+(?:\.\d+)?|\.\d+)\s*(inches|inch|in|centimeters|centimeter|cm)$/i;

/**
 * Converts a probability threshold label such as "6 in" or "≥ 0.25 in" to the target unit.
 * Only labels that are exactly a number plus a known amount unit change; any other text is returned as typed.
 * Labels already in the target unit are returned unchanged, so toggling units never rewrites them.
 */
export const convertThresholdLabel = (label: string, amountUnit: WinterAmountUnit): string => {
  const match = AMOUNT_THRESHOLD_LABEL.exec(label.trim());
  if (!match) return label;
  const [, sign, digits, unit] = match;
  const from: WinterAmountUnit = /^(cm|centimeters?)$/i.test(unit) ? 'centimeters' : 'inches';
  if (from === amountUnit) return label;
  const converted = convertAmount(Number(digits), from, amountUnit);
  if (converted === null) return label;
  return `${sign ? `${sign} ` : ''}${converted} ${amountUnit === 'centimeters' ? 'cm' : 'in'}`;
};

/**
 * Returns the document in the new unit with every categorical category bound converted.
 * Probability layers keep their percent values; their threshold labels convert when they are exactly a number plus unit.
 */
export const convertDocAmounts = (doc: WinterForecastDoc, amountUnit: WinterAmountUnit): WinterForecastDoc => {
  if (doc.amountUnit === amountUnit) return doc;
  const from = doc.amountUnit;
  const layers = doc.layers.map((layer) => (layer.mode === 'probabilistic'
    ? { ...layer, threshold: convertThresholdLabel(layer.threshold, amountUnit) }
    : {
      ...layer,
      categories: layer.categories.map((category) => ({
        ...category,
        min: convertAmount(category.min, from, amountUnit),
        max: convertAmount(category.max, from, amountUnit),
      })),
    }));
  return { ...doc, amountUnit, layers };
};

// skipcq: JS-D1001
export const unitForMode = (mode: WinterLayerMode, amountUnit: WinterAmountUnit = 'inches'): string =>
  (mode === 'probabilistic' ? '%' : amountUnit === 'centimeters' ? 'cm' : 'in');

// skipcq: JS-D1001
export const amountUnitLabel = (amountUnit: WinterAmountUnit): string =>
  (amountUnit === 'centimeters' ? 'centimeters' : 'inches');

const rangeSuffix = (mode: WinterLayerMode, amountUnit: WinterAmountUnit): string =>
  (mode === 'probabilistic' ? '%' : ` ${unitForMode(mode, amountUnit)}`);

const normalizedRangeBound = (value: number | null | undefined): number | null =>
  (typeof value === 'number' ? value : null);

const formatRangeValue = (
  category: Pick<WinterCategory, 'min' | 'max'>,
  suffix: string,
  mode: WinterLayerMode,
): string => {
  const min = normalizedRangeBound(category.min);
  const max = normalizedRangeBound(category.max);
  if (min === null && max === null) return 'Any';
  if (min === null) return `<${formatNum(max)}${suffix}`;
  if (max === null) return mode === 'probabilistic' ? `${formatNum(min)}%+` : `${formatNum(min)}+${suffix}`;
  return `${formatNum(min)}-${formatNum(max)}${suffix}`;
};

// skipcq: JS-D1001
export const formatRange = (
  category: Pick<WinterCategory, 'min' | 'max'>,
  mode: WinterLayerMode,
  amountUnit: WinterAmountUnit = 'inches',
): string => formatRangeValue(category, rangeSuffix(mode, amountUnit), mode);

// skipcq: JS-D1001
export const formatWindowTime = (window: WinterWindow): string => {
  if (window.type === 'event') return window.starts || 'Time TBD';
  return `${window.starts || 'Start TBD'} - ${window.ends || 'End TBD'}`;
};

// skipcq: JS-D1001
export const kindLabel = (layer: WinterLayer): string => (layer.kind === 'ice' ? 'Ice' : 'Snow');
// skipcq: JS-D1001
export const modeLabel = (layer: WinterLayer): string => (layer.mode === 'probabilistic' ? 'Probabilistic' : 'Categorical');

// skipcq: JS-D1001
export const getActiveWindow = (doc: WinterForecastDoc): WinterWindow | null =>
  doc.windows.find((window) => window.id === doc.activeWindowId) ?? null;

// skipcq: JS-D1001
export const getActiveLayer = (doc: WinterForecastDoc): WinterLayer | null =>
  doc.layers.find((layer) => layer.id === doc.activeLayerId) ?? null;

// skipcq: JS-D1001
export const getWindowById = (doc: WinterForecastDoc, id: string | null): WinterWindow | null =>
  id ? doc.windows.find((window) => window.id === id) ?? null : null;

// skipcq: JS-D1001
export const getLayerById = (doc: WinterForecastDoc, id: string | null): WinterLayer | null =>
  id ? doc.layers.find((layer) => layer.id === id) ?? null : null;

// skipcq: JS-D1001
export const findCategory = (
  layer: WinterLayer | null | undefined,
  categoryId: string | null | undefined,
): WinterCategory | null => layer?.categories.find((category) => category.id === categoryId) ?? null;

// skipcq: JS-D1001
export const categoryColorForArea = (doc: WinterForecastDoc, area: WinterArea): string => {
  const layer = getLayerById(doc, area.layerId);
  const category = findCategory(layer, area.categoryId);
  return normalizeHex(category?.color, '#94a3b8');
};

// skipcq: JS-D1001
export const areaLabel = (doc: WinterForecastDoc, area: WinterArea): string => {
  const layer = getLayerById(doc, area.layerId);
  const category = findCategory(layer, area.categoryId);
  if (!layer) return 'Area';
  return category ? `${category.label} (${layer.name})` : `${layer.name} (no category)`;
};

// skipcq: JS-D1001
export const layerSwatchColor = (layer: WinterLayer): string => {
  const category = findCategory(layer, layer.activeCategoryId) ?? layer.categories[0];
  if (category) return normalizeHex(category.color, '#7dd3fc');
  return layer.kind === 'ice' ? '#f9a8d4' : '#7dd3fc';
};

export interface LegendLayer {
  layer: WinterLayer;
  categories: WinterCategory[];
}

/** Every visible layer that has categories, in display order (top layer first). */
export const getLegendLayers = (doc: WinterForecastDoc): LegendLayer[] =>
  doc.layers.filter((layer) => layer.visible && layer.categories.length > 0).map((layer) => ({
    layer,
    categories: layer.categories,
  }));

export interface CanvasShape {
  areaId: string;
  layerId: string;
  label: string;
  color: string;
  /** Outer ring in canvas coordinates, kept for map comparison previews. */
  points: Array<[number, number]>;
  /** Every ring including holes, in canvas coordinates, for hole-aware SVG/PNG exports. */
  rings: Array<Array<[number, number]>>;
}

/** Visible areas for a window, bottom layer first so top layers draw over lower ones. */
// @codescene(disable:"Complex Method", disable:"Bumpy Road Ahead")
export const getCanvasShapes = (doc: WinterForecastDoc, windowId: string | null): CanvasShape[] => {
  const bounds = getCanvasBounds(doc, windowId);
  const orderedLayers = [...doc.layers].reverse();
  const shapes: CanvasShape[] = [];
  for (const layer of orderedLayers) {
    if (!layer.visible) continue;
    for (const area of doc.areas) {
      if (area.layerId !== layer.id) continue;
      if (area.windowId !== null && area.windowId !== windowId) continue;
      const category = findCategory(layer, area.categoryId);
      const rings = canvasRingsForArea(area, bounds);
      shapes.push({
        areaId: area.id,
        layerId: layer.id,
        label: category ? category.label : layer.name,
        color: category ? normalizeHex(category.color, '#94a3b8') : '#94a3b8',
        points: rings[0] ?? [],
        rings,
      });
    }
  }
  return shapes;
};

// skipcq: JS-D1001
// @codescene(disable:"Complex Method", disable:"Complex Conditional", disable:"Bumpy Road Ahead")
// skipcq: JS-D1001
export const usedCategoriesForWindow = (doc: WinterForecastDoc, windowId: string): Array<{ layer: WinterLayer; category: WinterCategory; count: number }> => {
  const out: Array<{ layer: WinterLayer; category: WinterCategory; count: number }> = [];
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    const counts = new Map<string, number>();
    for (const area of doc.areas) {
      if (area.layerId !== layer.id || !area.categoryId) continue;
      if (area.windowId !== null && area.windowId !== windowId) continue;
      counts.set(area.categoryId, (counts.get(area.categoryId) ?? 0) + 1);
    }
    for (const category of layer.categories) {
      const count = counts.get(category.id) ?? 0;
      if (count > 0) out.push({ layer, category, count });
    }
  }
  return out;
};

// skipcq: JS-D1001
export const isEmptyDoc = (doc: WinterForecastDoc): boolean =>
  doc.windows.length === 0
  && doc.layers.length === 0
  && doc.areas.length === 0
  && doc.timeline.length === 0;

// skipcq: JS-D1001
export const wordCount = (html: string): number => {
  const text = html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim();
  return text ? text.split(/\s+/).length : 0;
};

/* ---------------- Sample forecast ---------------- */

const SAMPLE_WINDOWS: WinterWindow[] = [
  { id: 'w1', name: 'Thursday night', type: 'period', starts: 'Thu Dec 17, 7:00 PM', ends: 'Fri Dec 18, 7:00 AM' },
  { id: 'w2', name: 'Friday storm', type: 'period', starts: 'Fri Dec 18, 7:00 AM', ends: 'Sat Dec 19, 1:00 PM' },
  { id: 'w3', name: 'Weekend ice', type: 'event', starts: 'Sat Dec 19, 4:00 PM', ends: '' },
];

const SAMPLE_LAYERS: WinterLayer[] = [
  {
    id: 'l1', name: 'Snowfall total', kind: 'snow', mode: 'categorical', threshold: '', visible: true, activeCategoryId: 'c4',
    categories: [
      { id: 'c1', label: 'Coating', color: '#bae6fd', min: 0, max: 1 },
      { id: 'c2', label: 'Light', color: '#7dd3fc', min: 1, max: 2.5 },
      { id: 'c3', label: 'Moderate', color: '#38bdf8', min: 3, max: 6 },
      { id: 'c4', label: 'Heavy', color: '#2563eb', min: 6, max: 12 },
      { id: 'c5', label: 'Extreme', color: '#6d28d9', min: 12, max: null },
    ],
  },
  {
    id: 'l2', name: 'Ice accumulation', kind: 'ice', mode: 'categorical', threshold: '', visible: true, activeCategoryId: 'c8',
    categories: [
      { id: 'c6', label: 'Trace', color: '#fbcfe8', min: 0, max: 0.05 },
      { id: 'c7', label: 'Light', color: '#f9a8d4', min: 0.05, max: 0.1 },
      { id: 'c8', label: 'Moderate', color: '#ec4899', min: 0.1, max: 0.25 },
      { id: 'c9', label: 'Heavy', color: '#be185d', min: 0.25, max: null },
    ],
  },
  {
    id: 'l3', name: 'Snow ≥ 6 in', kind: 'snow', mode: 'probabilistic', threshold: '6 in', visible: false, activeCategoryId: 'c11',
    categories: [
      { id: 'c10', label: 'Low', color: '#a5b4fc', min: 10, max: 40 },
      { id: 'c11', label: 'Medium', color: '#6366f1', min: 40, max: 70 },
      { id: 'c12', label: 'High', color: '#312e81', min: 70, max: 100 },
    ],
  },
  {
    id: 'l4', name: 'Ice ≥ 0.25 in', kind: 'ice', mode: 'probabilistic', threshold: '0.25 in', visible: false, activeCategoryId: 'c14',
    categories: [
      { id: 'c13', label: 'Slight', color: '#fda4af', min: 10, max: 40 },
      { id: 'c14', label: 'Likely', color: '#fb7185', min: 40, max: 70 },
      { id: 'c15', label: 'Very likely', color: '#e11d48', min: 70, max: 100 },
    ],
  },
];

type SampleShape = [id: string, windowId: string, layerId: string, categoryId: string, points: Array<[number, number]>];

const SAMPLE_SHAPES: SampleShape[] = [
  // Thursday night
  ['p1', 'w1', 'l1', 'c4', [[456, 142], [536, 130], [580, 178], [540, 228], [468, 218], [442, 178]]],
  ['p2', 'w1', 'l1', 'c3', [[400, 182], [520, 140], [620, 170], [664, 230], [612, 292], [482, 282], [410, 242]]],
  ['p3', 'w1', 'l1', 'c2', [[96, 162], [240, 128], [362, 150], [432, 212], [392, 282], [242, 302], [122, 262]]],
  ['p4', 'w1', 'l1', 'c1', [[86, 70], [212, 48], [262, 112], [200, 170], [100, 152], [64, 112]]],
  ['p5', 'w1', 'l1', 'c2', [[626, 220], [720, 188], [764, 250], [704, 292], [640, 270]]],
  ['p6', 'w1', 'l2', 'c7', [[112, 292], [230, 280], [292, 350], [242, 420], [130, 402], [82, 342]]],
  ['p7', 'w1', 'l2', 'c8', [[260, 382], [360, 340], [440, 380], [420, 442], [320, 462], [250, 432]]],
  ['p8', 'w1', 'l3', 'c11', [[300, 150], [460, 128], [502, 220], [360, 262]]],
  ['p9', 'w1', 'l4', 'c13', [[650, 330], [780, 320], [800, 420], [690, 450]]],
  // Friday storm
  ['p10', 'w2', 'l1', 'c2', [[88, 122], [200, 100], [300, 150], [282, 260], [160, 282], [76, 222]]],
  ['p11', 'w2', 'l1', 'c3', [[280, 140], [430, 110], [560, 140], [622, 220], [560, 302], [420, 312], [310, 252]]],
  ['p12', 'w2', 'l1', 'c4', [[560, 160], [700, 140], [820, 180], [860, 270], [800, 350], [680, 360], [580, 292]]],
  ['p13', 'w2', 'l1', 'c5', [[700, 250], [800, 240], [842, 310], [790, 372], [700, 350], [670, 300]]],
  ['p14', 'w2', 'l1', 'c1', [[84, 42], [150, 32], [190, 90], [110, 112], [70, 82]]],
  ['p15', 'w2', 'l2', 'c6', [[180, 340], [330, 320], [470, 350], [500, 410], [380, 452], [220, 430], [160, 380]]],
  ['p16', 'w2', 'l2', 'c8', [[340, 372], [470, 350], [562, 390], [522, 452], [400, 462], [340, 420]]],
  ['p17', 'w2', 'l2', 'c7', [[580, 380], [700, 360], [800, 400], [762, 470], [620, 470], [560, 430]]],
  ['p18', 'w2', 'l3', 'c12', [[650, 180], [780, 170], [822, 260], [742, 320], [640, 280]]],
  ['p19', 'w2', 'l4', 'c14', [[620, 390], [740, 372], [820, 420], [760, 480], [650, 470]]],
  // Weekend ice
  ['p20', 'w3', 'l1', 'c2', [[120, 90], [300, 70], [450, 100], [472, 190], [342, 222], [200, 202], [120, 150]]],
  ['p21', 'w3', 'l1', 'c3', [[422, 200], [580, 170], [702, 222], [692, 302], [560, 322], [442, 282]]],
  ['p22', 'w3', 'l2', 'c7', [[110, 280], [250, 260], [362, 310], [332, 382], [200, 412], [110, 362]]],
  ['p23', 'w3', 'l2', 'c8', [[340, 300], [500, 280], [622, 330], [592, 412], [452, 432], [350, 382]]],
  ['p24', 'w3', 'l2', 'c9', [[600, 330], [740, 300], [852, 362], [802, 442], [682, 462], [600, 412]]],
  ['p25', 'w3', 'l3', 'c11', [[300, 160], [470, 130], [600, 172], [580, 270], [420, 292], [300, 240]]],
  ['p26', 'w3', 'l4', 'c15', [[620, 340], [740, 320], [840, 370], [790, 450], [680, 460], [610, 410]]],
];

const SAMPLE_TIMELINE: WinterTimelineEntry[] = [
  { id: 't1', time: 'Thu 4:00 PM', title: 'First flakes arrive northwest', note: 'Light snow spreads in after sunset. Roads may stay wet at first.', windowId: 'w1' },
  { id: 't2', time: 'Fri 2:00 AM', title: 'Heavy band sets up near I-35', note: 'A short window for 1 in/hr rates under the strongest frontogenesis.', windowId: 'w1' },
  { id: 't3', time: 'Fri 10:00 AM', title: 'Changeover to ice south', note: 'The warm nose lifts north. Ice totals favored along and south of US-34.', windowId: 'w2' },
  { id: 't4', time: 'Sat 6:00 PM', title: 'Weekend wave develops', note: 'A second round of freezing rain builds east of the Mississippi.', windowId: 'w3' },
  { id: 't5', time: 'Sun 9:00 AM', title: 'Storm exits, cold air rushes in', note: '', windowId: null },
];

const SAMPLE_DISCUSSION = `<h3>Thursday night into Friday</h3>
<p>Snow spreads from northwest to southeast after sunset Thursday. The strongest band should set up along and just east of I-35 between midnight and 6 AM, where frontogenesis looks best on the latest guidance. I went with <strong>6 to 12 inches</strong> in that corridor and kept a sharp cutoff to the west.</p>
<p>South of the warm nose, precipitation changes to freezing rain. I drew light ice from southwest Iowa into Missouri and a moderate band closer to the Mississippi River valley.</p>
<blockquote>Friday afternoon: precipitation tapers west to east. Watch the Saturday evening wave for a second round of ice.</blockquote>
<h3>Confidence</h3>
<p>Medium on placement, lower on totals. The latest run shifted the heavy band about 30 miles south, so I trimmed the extreme contour back.</p>`;

// skipcq: JS-D1001
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// skipcq: JS-D1001
export const createBlankDoc = (): WinterForecastDoc => ({
  version: 1,
  title: '',
  amountUnit: 'inches',
  activeWindowId: null,
  activeLayerId: null,
  windows: [],
  layers: [],
  areas: [],
  timeline: [],
  discussion: '',
});

// skipcq: JS-D1001
export const createExampleDoc = (): WinterForecastDoc => ({
  version: 1,
  title: 'December 17-19 winter storm',
  amountUnit: 'inches',
  activeWindowId: 'w1',
  activeLayerId: 'l1',
  windows: clone(SAMPLE_WINDOWS),
  layers: clone(SAMPLE_LAYERS),
  areas: SAMPLE_SHAPES.flatMap(([id, windowId, layerId, categoryId, points]) => {
    const geometry = polygonFromCanvas(points);
    return geometry ? [{ id, windowId, layerId, categoryId, geometry }] : [];
  }),
  timeline: clone(SAMPLE_TIMELINE),
  discussion: SAMPLE_DISCUSSION,
});

/* ---------------- Discussion/HTML + storage sanitization ---------------- */

const ALLOWED_DISCUSSION_TAGS = new Set([
  'P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'DIV', 'SPAN',
]);
const DROPPED_DISCUSSION_TAGS = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'SVG', 'MATH', 'FORM', 'INPUT',
  'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION', 'IMG', 'VIDEO', 'AUDIO', 'SOURCE', 'CANVAS', 'TEMPLATE', 'NOSCRIPT',
]);

/** Keeps only inline formatting tags with no attributes, dropping active content and layout styles. */
const sanitizeDiscussionNode = (node: Node): void => {
  if (node.nodeType === Node.TEXT_NODE) return;
  if (node.nodeType !== Node.ELEMENT_NODE) {
    node.parentNode?.removeChild(node);
    return;
  }
  const element = node as HTMLElement;
  if (DROPPED_DISCUSSION_TAGS.has(element.tagName)) {
    element.remove();
    return;
  }
  if (!ALLOWED_DISCUSSION_TAGS.has(element.tagName)) {
    Array.from(element.childNodes).forEach(sanitizeDiscussionNode);
    const parent = element.parentNode;
    if (!parent) return;
    while (element.firstChild) parent.insertBefore(element.firstChild, element);
    parent.removeChild(element);
    return;
  }
  Array.from(element.attributes).forEach((attribute) => element.removeAttribute(attribute.name));
  Array.from(element.childNodes).forEach(sanitizeDiscussionNode);
};

// @codescene(disable:"Complex Method", disable:"Complex Conditional")
export const sanitizeDiscussionHtml = (html: unknown): string => {
  const raw = String(html ?? '');
  if (!raw) return '';
  if (typeof DOMParser === 'undefined') return '';
  try {
    const doc = new DOMParser().parseFromString(`<div id="winter-discussion-root">${raw}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return '';
    Array.from(root.childNodes).forEach(sanitizeDiscussionNode);
    return root.innerHTML;
  } catch {
    return '';
  }
};

// skipcq: JS-D1001
// @codescene(disable:"Complex Conditional")
// skipcq: JS-D1001
const numberOr = (value: unknown, fallback: number | null): number | null => {
  if (value === null || value === undefined || value === '') return fallback === null ? null : fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : (fallback === null ? null : fallback);
};

const legacyCategoryMin = (value: unknown): number | null => {
  if (value === null || value === '') return null;
  return numberOr(value, 0) ?? 0;
};

const legacyThresholds = (value: unknown): number[] | undefined =>
  (Array.isArray(value) ? value.map(Number).filter(Number.isFinite) : undefined);

const preserveUnknownId = (value: string): string | null => {
  if (!value.trim()) return null;
  return value.slice(0, 128);
};

const resolveAreaLayerId = (oldLayerId: string, layerMap: Map<string, string>): string | null => {
  const mapped = layerMap.get(oldLayerId);
  if (mapped) return mapped;
  return preserveUnknownId(oldLayerId);
};

const resolveAreaCategoryId = (
  oldLayerId: string,
  oldCategoryId: string,
  categoryMap: Map<string, string>,
): string | null => {
  const mapped = categoryMap.get(`${oldLayerId}::${oldCategoryId}`);
  if (mapped) return mapped;
  return preserveUnknownId(oldCategoryId);
};

/** Options for reading a stored draft: stored ids stay stable so the Redux envelope still lines up. */
export interface SanitizeWinterDocOptions {
  preserveIds?: boolean;
}

const isMissingWindowId = (value: unknown): boolean => value === null || value === undefined;

/** Resolves a stored area's window link, keeping unlinked areas as null and dropping stale links. */
const resolveStoredAreaWindowId = (
  value: unknown,
  windowMap: Map<string, string>,
): string | null | undefined => {
  if (isMissingWindowId(value)) return null;
  if (value === '') return null;
  return windowMap.get(String(value));
};

/** Validates and re-keys an imported or stored JSON document; returns null if the shape is unusable. */
export const sanitizeWinterDoc = (raw: unknown, options: SanitizeWinterDocOptions = {}): WinterForecastDoc | null => {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  if (source.format !== undefined && source.format !== WINTER_EXPORT_FORMAT) return null;
  if (!Array.isArray(source.windows) || !Array.isArray(source.layers)) return null;
  const preserveIds = options.preserveIds === true;
  const pickId = (oldId: string, prefix: string, used: Set<string>): string => {
    const id = preserveIds && oldId && !used.has(oldId) ? oldId : newId(prefix);
    used.add(id);
    return id;
  };

  const windowIds = new Set<string>();
  const windowMap = new Map<string, string>();
  const windows: WinterWindow[] = source.windows.map((item) => {
    const record = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const oldId = String(record.id ?? '');
    const id = pickId(oldId, 'w', windowIds);
    if (oldId) windowMap.set(oldId, id);
    return {
      id,
      name: String(record.name ?? 'Untitled window').slice(0, MAX_WINTER_NAME_LENGTH) || 'Untitled window',
      type: record.type === 'event' ? 'event' : 'period',
      starts: String(record.starts ?? record.start ?? 'Time TBD').slice(0, 80),
      ends: String(record.ends ?? record.end ?? '').slice(0, 80),
    };
  });

  const layerIds = new Set<string>();
  const layerMap = new Map<string, string>();
  const categoryMap = new Map<string, string>();
  // @codescene(disable:"Complex Method")
  const layers: WinterLayer[] = source.layers.map((item) => {
    const record = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const oldId = String(record.id ?? '');
    const id = pickId(oldId, 'l', layerIds);
    if (oldId) layerMap.set(oldId, id);
    const kind = record.kind === 'ice' ? 'ice' : 'snow';
    const mode = record.mode === 'probabilistic' ? 'probabilistic' : 'categorical';
    const rawCategories = Array.isArray(record.categories) ? record.categories : [];
    const categoryIds = new Set<string>();
    const categories: WinterCategory[] = rawCategories.map((categoryItem) => {
      const categoryRecord = (categoryItem && typeof categoryItem === 'object' ? categoryItem : {}) as Record<string, unknown>;
      const oldCategoryId = String(categoryRecord.id ?? '');
      const categoryId = pickId(oldCategoryId, 'c', categoryIds);
      if (oldCategoryId) categoryMap.set(`${oldId}::${oldCategoryId}`, categoryId);
      return {
        id: categoryId,
        label: String(categoryRecord.label ?? 'Category').slice(0, 60) || 'Category',
        color: normalizeHex(categoryRecord.color, '#38bdf8'),
        min: legacyCategoryMin(categoryRecord.min),
        max: numberOr(categoryRecord.max, null),
      };
    });
    const oldActiveCategory = String(record.activeCategoryId ?? '');
    const activeCategoryId = categoryMap.get(`${oldId}::${oldActiveCategory}`) ?? categories[0]?.id ?? null;
    const thresholds = legacyThresholds(record.thresholds);
    return {
      id,
      name: String(record.name ?? 'Layer').slice(0, 80) || 'Layer',
      kind,
      mode,
      threshold: String(record.threshold ?? '').slice(0, 60),
      ...(thresholds !== undefined ? { thresholds } : {}),
      visible: record.visible !== false,
      activeCategoryId,
      categories,
    };
  });

  const areaIds = new Set<string>();
  const areas: WinterArea[] = [];
  if (Array.isArray(source.areas)) {
    for (const item of source.areas) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const geometry = record.geometry;
      if (!isValidPolygon(geometry)) continue;
      const windowId = resolveStoredAreaWindowId(record.windowId, windowMap);
      const oldLayerId = String(record.layerId ?? '');
      const layerId = resolveAreaLayerId(oldLayerId, layerMap);
      if (windowId === undefined || !layerId) continue;
      const oldCategoryId = String(record.categoryId ?? '');
      const categoryId = resolveAreaCategoryId(oldLayerId, oldCategoryId, categoryMap);
      areas.push({
        id: pickId(String(record.id ?? ''), 'p', areaIds),
        windowId,
        layerId,
        categoryId,
        threshold: numberOr(record.threshold, null),
        geometry: {
          type: 'Polygon',
          coordinates: geometry.coordinates.map((ring) =>
            ring.map((position) => [clamp(Number(position[0]), -180, 180), clamp(Number(position[1]), -90, 90)] as Position)),
        },
      });
    }
  }

  const timelineIds = new Set<string>();
  const timeline: WinterTimelineEntry[] = Array.isArray(source.timeline)
    ? source.timeline.map((item) => {
      const record = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const linked = String(record.windowId ?? '');
      return {
        id: pickId(String(record.id ?? ''), 't', timelineIds),
        time: String(record.time ?? 'Time TBD').slice(0, 80),
        title: String(record.title ?? 'Untitled entry').slice(0, MAX_WINTER_NAME_LENGTH),
        note: String(record.note ?? '').slice(0, MAX_WINTER_TIMELINE_DETAIL_LENGTH),
        windowId: windowMap.get(linked) ?? null,
      };
    })
    : [];

  const oldActiveWindow = String(source.activeWindowId ?? '');
  const oldActiveLayer = String(source.activeLayerId ?? '');
  const activeWindowId = windowMap.get(oldActiveWindow) ?? windows[0]?.id ?? null;
  const activeLayerId = layerMap.get(oldActiveLayer) ?? layers[0]?.id ?? null;

  return {
    version: 1,
    title: String(source.title ?? 'Untitled winter forecast').slice(0, 120),
    amountUnit: source.amountUnit === 'centimeters' ? 'centimeters' : 'inches',
    activeWindowId,
    activeLayerId,
    windows,
    layers,
    areas,
    timeline,
    discussion: sanitizeDiscussionHtml(source.discussion),
  };
};
