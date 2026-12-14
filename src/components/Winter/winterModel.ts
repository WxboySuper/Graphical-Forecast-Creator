/**
 * Winter workspace data model: time windows, layers with custom categories,
 * drawn shapes, the storm timeline, and the discussion. Everything here is pure:
 * `applyWinterAction` returns a new forecast and never touches the DOM, storage,
 * or the map. Amounts are stored in inches (the canonical unit) and converted
 * for display, so switching the units setting never loses precision.
 */
import type { Polygon } from 'geojson';

export const WINTER_MAX_HOUR = 96;
const CM_PER_INCH = 2.54;

export type WinterUnits = 'in' | 'cm';
export type WinterWindowKind = 'period' | 'event';
export type WinterLayerKind = 'snow' | 'ice';
export type WinterLayerType = 'categorical' | 'probabilistic';

export interface WinterWindow {
  id: string;
  name: string;
  kind: WinterWindowKind;
  /** Hours from the start of the forecast axis. */
  startHour: number;
  endHour: number;
}

/** A user-defined band. Categorical layers use inches; probabilistic layers use percent. */
export interface WinterCategory {
  id: string;
  label: string;
  color: string;
  min: number | null;
  max: number | null;
}

export interface WinterLayer {
  id: string;
  name: string;
  kind: WinterLayerKind;
  type: WinterLayerType;
  visible: boolean;
  categories: WinterCategory[];
}

export interface WinterShape {
  id: string;
  windowId: string;
  layerId: string;
  categoryId: string;
  /** Longitude/latitude ring, as GeoJSON. */
  polygon: Polygon;
}

export interface WinterTimelineEntry {
  id: string;
  hour: number;
  text: string;
  windowId: string | null;
}

export interface WinterForecast {
  units: WinterUnits;
  windows: WinterWindow[];
  layers: WinterLayer[];
  shapes: WinterShape[];
  timeline: WinterTimelineEntry[];
  discussion: string;
}

export type WinterAction =
  | { type: 'addWindow'; window: WinterWindow }
  | { type: 'updateWindow'; id: string; patch: Partial<Omit<WinterWindow, 'id'>> }
  | { type: 'removeWindow'; id: string }
  | { type: 'addLayer'; layer: WinterLayer }
  | { type: 'updateLayer'; id: string; patch: Partial<Pick<WinterLayer, 'name' | 'kind' | 'visible'>> }
  | { type: 'removeLayer'; id: string }
  | { type: 'moveLayer'; id: string; direction: -1 | 1 }
  | { type: 'addCategory'; layerId: string; category: WinterCategory }
  | { type: 'updateCategory'; layerId: string; categoryId: string; patch: Partial<Omit<WinterCategory, 'id'>> }
  | { type: 'removeCategory'; layerId: string; categoryId: string }
  | { type: 'addShape'; shape: WinterShape }
  | { type: 'updateShapePolygon'; id: string; polygon: Polygon }
  | { type: 'removeShape'; id: string }
  | { type: 'addTimelineEntry'; entry: WinterTimelineEntry }
  | { type: 'updateTimelineEntry'; id: string; patch: Partial<Omit<WinterTimelineEntry, 'id'>> }
  | { type: 'removeTimelineEntry'; id: string }
  | { type: 'setDiscussion'; text: string }
  | { type: 'setUnits'; units: WinterUnits }
  | { type: 'replaceForecast'; forecast: WinterForecast };

const round = (value: number, digits: number): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export const emptyWinterForecast = (): WinterForecast => ({
  units: 'in',
  windows: [],
  layers: [],
  shapes: [],
  timeline: [],
  discussion: '',
});

/** Returns the unit label for a layer's amounts: inches or centimetres for categorical, percent for probabilistic. */
export const amountUnitLabel = (layer: Pick<WinterLayer, 'type'>, units: WinterUnits): string =>
  layer.type === 'probabilistic' ? '%' : units;

/** Converts a stored amount (inches, or percent) into the value shown to the user. */
export const amountToDisplay = (value: number | null, layer: Pick<WinterLayer, 'type'>, units: WinterUnits): number | null => {
  if (value === null) return null;
  if (layer.type === 'probabilistic') return value;
  return units === 'cm' ? round(value * CM_PER_INCH, 2) : round(value, 3);
};

/**
 * Parses a typed amount back into storage units. Empty text means "no limit" (null);
 * text that is not a number returns undefined so the caller can reject the edit.
 */
export const amountFromInput = (text: string, layer: Pick<WinterLayer, 'type'>, units: WinterUnits): number | null | undefined => {
  if (text.trim() === '') return null;
  const typed = Number(text);
  if (!Number.isFinite(typed)) return undefined;
  if (layer.type === 'probabilistic') return round(typed, 2);
  return round(units === 'cm' ? typed / CM_PER_INCH : typed, 4);
};

/** Human range for a category, such as "1–3 in" or "60% and up". */
export const formatCategoryRange = (category: WinterCategory, layer: WinterLayer, units: WinterUnits): string => {
  const unit = amountUnitLabel(layer, units);
  const min = amountToDisplay(category.min, layer, units);
  const max = amountToDisplay(category.max, layer, units);
  const suffix = layer.type === 'probabilistic' ? unit : ` ${unit}`;
  if (min !== null && max !== null) return `${min}–${max}${suffix}`;
  if (min !== null) return `${min}${suffix} and up`;
  if (max !== null) return `under ${max}${suffix}`;
  return 'any amount';
};

/** Returns the window's label for lists and maps, such as "Sat night · 0–18 h". */
export const formatWindowSpan = (window: Pick<WinterWindow, 'startHour' | 'endHour'>): string =>
  `${window.startHour}–${window.endHour} h`;

/** Makes a stored forecast safe to use: unknown or missing fields fall back to empty values. */
export const normalizeWinterForecast = (value: unknown): WinterForecast | null => {
  if (!value || typeof value !== 'object') return null;
  const input = value as Partial<Record<keyof WinterForecast, unknown>>;
  const list = <T,>(item: unknown): T[] => (Array.isArray(item) ? (item as T[]) : []);
  if (!('windows' in input) || !('layers' in input)) return null;
  return {
    units: input.units === 'cm' ? 'cm' : 'in',
    windows: list<WinterWindow>(input.windows),
    layers: list<WinterLayer>(input.layers),
    shapes: list<WinterShape>(input.shapes),
    timeline: list<WinterTimelineEntry>(input.timeline),
    discussion: typeof input.discussion === 'string' ? input.discussion : '',
  };
};

const mapLayer = (forecast: WinterForecast, layerId: string, change: (layer: WinterLayer) => WinterLayer): WinterForecast => ({
  ...forecast,
  layers: forecast.layers.map((layer) => (layer.id === layerId ? change(layer) : layer)),
});

/**
 * Applies one edit. Returns the same object when nothing changes, so the history
 * hook can skip recording no-op edits.
 */
export const applyWinterAction = (forecast: WinterForecast, action: WinterAction): WinterForecast => {
  switch (action.type) {
    case 'addWindow':
      return { ...forecast, windows: [...forecast.windows, action.window] };
    case 'updateWindow':
      return { ...forecast, windows: forecast.windows.map((w) => (w.id === action.id ? { ...w, ...action.patch } : w)) };
    case 'removeWindow':
      return {
        ...forecast,
        windows: forecast.windows.filter((w) => w.id !== action.id),
        shapes: forecast.shapes.filter((s) => s.windowId !== action.id),
        timeline: forecast.timeline.map((t) => (t.windowId === action.id ? { ...t, windowId: null } : t)),
      };
    case 'addLayer':
      return { ...forecast, layers: [...forecast.layers, action.layer] };
    case 'updateLayer':
      return { ...forecast, layers: forecast.layers.map((l) => (l.id === action.id ? { ...l, ...action.patch } : l)) };
    case 'removeLayer':
      return {
        ...forecast,
        layers: forecast.layers.filter((l) => l.id !== action.id),
        shapes: forecast.shapes.filter((s) => s.layerId !== action.id),
      };
    case 'moveLayer': {
      const index = forecast.layers.findIndex((l) => l.id === action.id);
      const target = index + action.direction;
      if (index < 0 || target < 0 || target >= forecast.layers.length) return forecast;
      const layers = [...forecast.layers];
      [layers[index], layers[target]] = [layers[target], layers[index]];
      return { ...forecast, layers };
    }
    case 'addCategory':
      return mapLayer(forecast, action.layerId, (l) => ({ ...l, categories: [...l.categories, action.category] }));
    case 'updateCategory':
      return mapLayer(forecast, action.layerId, (l) => ({
        ...l,
        categories: l.categories.map((c) => (c.id === action.categoryId ? { ...c, ...action.patch } : c)),
      }));
    case 'removeCategory':
      return {
        ...mapLayer(forecast, action.layerId, (l) => ({ ...l, categories: l.categories.filter((c) => c.id !== action.categoryId) })),
        shapes: forecast.shapes.filter((s) => s.categoryId !== action.categoryId),
      };
    case 'addShape':
      return { ...forecast, shapes: [...forecast.shapes, action.shape] };
    case 'updateShapePolygon':
      return { ...forecast, shapes: forecast.shapes.map((s) => (s.id === action.id ? { ...s, polygon: action.polygon } : s)) };
    case 'removeShape':
      return { ...forecast, shapes: forecast.shapes.filter((s) => s.id !== action.id) };
    case 'addTimelineEntry':
      return { ...forecast, timeline: [...forecast.timeline, action.entry] };
    case 'updateTimelineEntry':
      return {
        ...forecast,
        timeline: forecast.timeline.map((t) => (t.id === action.id ? { ...t, ...action.patch } : t)),
      };
    case 'removeTimelineEntry':
      return { ...forecast, timeline: forecast.timeline.filter((t) => t.id !== action.id) };
    case 'setDiscussion':
      return forecast.discussion === action.text ? forecast : { ...forecast, discussion: action.text };
    case 'setUnits':
      return forecast.units === action.units ? forecast : { ...forecast, units: action.units };
    case 'replaceForecast':
      return action.forecast;
    default:
      return forecast;
  }
};

/** Shapes drawn in one window for the layers that are shown. */
export const visibleShapesForWindow = (forecast: WinterForecast, windowId: string | null): WinterShape[] => {
  if (!windowId) return [];
  const shown = new Set(forecast.layers.filter((l) => l.visible).map((l) => l.id));
  return forecast.shapes.filter((s) => s.windowId === windowId && shown.has(s.layerId));
};

/** Returns the category a shape was drawn with, if it still exists. */
export const findShapeCategory = (forecast: WinterForecast, shape: WinterShape): { layer: WinterLayer; category: WinterCategory } | null => {
  const layer = forecast.layers.find((l) => l.id === shape.layerId);
  const category = layer?.categories.find((c) => c.id === shape.categoryId);
  return layer && category ? { layer, category } : null;
};

/** Stable sample forecast for the "Load example" action and the mockup-style review. */
export const sampleWinterForecast = (): WinterForecast => {
  const trace = { id: 'c-trace', label: 'Trace to 1 in', color: '#bfdbfe', min: 0, max: 1 };
  const band = { id: 'c-mid', label: '1 to 3 in', color: '#60a5fa', min: 1, max: 3 };
  const heavy = { id: 'c-heavy', label: '3 to 6 in', color: '#2563eb', min: 3, max: 6 };
  const top = { id: 'c-top', label: '6 in and up', color: '#1e3a8a', min: 6, max: null };
  const iceLow = { id: 'c-ice-low', label: 'Low chance', color: '#a5f3fc', min: 10, max: 30 };
  const iceHigh = { id: 'c-ice-high', label: 'High chance', color: '#0e7490', min: 30, max: 100 };
  const lake = { id: 'c-lake', label: 'Heavy bands', color: '#db2777', min: 0.1, max: null };
  const ring = (points: [number, number][]): Polygon => ({ type: 'Polygon', coordinates: [[...points, points[0]]] });
  return {
    units: 'in',
    windows: [
      { id: 'w-night', name: 'Saturday night', kind: 'period', startHour: 0, endHour: 18 },
      { id: 'w-burst', name: 'Sunday snow burst', kind: 'event', startHour: 18, endHour: 36 },
      { id: 'w-lake', name: 'Lake-effect bands', kind: 'event', startHour: 30, endHour: 60 },
    ],
    layers: [
      { id: 'l-snow', name: 'Snow totals', kind: 'snow', type: 'categorical', visible: true, categories: [trace, band, heavy, top] },
      { id: 'l-ice', name: 'Ice accretion', kind: 'ice', type: 'probabilistic', visible: true, categories: [iceLow, iceHigh] },
      { id: 'l-sleet', name: 'Lake sleet', kind: 'ice', type: 'categorical', visible: true, categories: [lake] },
    ],
    shapes: [
      { id: 's-1', windowId: 'w-night', layerId: 'l-snow', categoryId: 'c-trace', polygon: ring([[-101, 45], [-91, 47], [-84, 44], [-86, 38], [-95, 38], [-101, 41]]) },
      { id: 's-2', windowId: 'w-night', layerId: 'l-snow', categoryId: 'c-mid', polygon: ring([[-99, 44], [-91, 45.5], [-86, 42.5], [-90, 39.5], [-97, 40]]) },
      { id: 's-3', windowId: 'w-night', layerId: 'l-snow', categoryId: 'c-heavy', polygon: ring([[-96, 43], [-91, 44], [-88, 42], [-92, 40.5], [-96, 41.5]]) },
      { id: 's-4', windowId: 'w-night', layerId: 'l-ice', categoryId: 'c-ice-low', polygon: ring([[-98, 46], [-93, 47], [-94, 44.5], [-98, 44.5]]) },
      { id: 's-5', windowId: 'w-night', layerId: 'l-ice', categoryId: 'c-ice-high', polygon: ring([[-96, 45.5], [-93, 45.8], [-93.5, 44.5], [-96, 44.5]]) },
      { id: 's-6', windowId: 'w-burst', layerId: 'l-snow', categoryId: 'c-mid', polygon: ring([[-95, 46], [-86, 46.5], [-84, 40], [-93, 38.5], [-96, 42]]) },
      { id: 's-7', windowId: 'w-burst', layerId: 'l-snow', categoryId: 'c-top', polygon: ring([[-91, 45], [-88, 44.5], [-89, 42.5], [-91, 43]]) },
      { id: 's-8', windowId: 'w-lake', layerId: 'l-sleet', categoryId: 'c-lake', polygon: ring([[-88, 44], [-85.5, 45], [-85, 43], [-87, 42.5]]) },
    ],
    timeline: [
      { id: 't-1', hour: 0, text: 'Upper low closes off over the Plains', windowId: 'w-night' },
      { id: 't-2', hour: 20, text: 'Warm-front ice band sets up across the ridge', windowId: 'w-night' },
      { id: 't-3', hour: 30, text: 'Second wave arrives; snow rates pick up', windowId: 'w-burst' },
      { id: 't-4', hour: 44, text: 'Cold air over the lake: bands redevelop', windowId: 'w-lake' },
    ],
    discussion: 'Saturday night: a shallow cold layer holds over the ridge while warm air rides over it, so ice is the main concern there.\n\nSunday: the second wave tracks through the valley. The 3 to 6 inch zone is where confidence is lowest, so that edge is drawn wide.',
  };
};

/** Creates an id that is unique enough for one browser's local forecast. */
export const makeWinterId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
