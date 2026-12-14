/**
 * Winter workspace model helpers: sample data, geometry conversion between
 * canvas coordinates and EPSG:4326 polygons, display formatting, JSON
 * import/export sanitization, and the standalone SVG map export.
 */
import type { Polygon, Position } from 'geojson';
import type {
  WinterArea,
  WinterCategory,
  WinterForecastDoc,
  WinterLayer,
  WinterLayerMode,
  WinterTimelineEntry,
  WinterWindow,
} from './winterTypes';

export const WINTER_STORAGE_KEY = 'gfc-winter-workspace-draft-v1';
export const WINTER_EXPORT_FORMAT = 'gfc-winter-forecast';

/** Geographic frame the map opens on: upper Midwest / Great Lakes. */
export const WINTER_DOMAIN = { west: -103, south: 37, east: -84, north: 48 } as const;
export const CANVAS_WIDTH = 1000;
export const CANVAS_HEIGHT = 600;

export const newId = (prefix: string): string =>
  `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;

export const normalizeHex = (value: unknown, fallback: string): string => {
  let s = String(value ?? '').trim();
  if (/^#[0-9a-f]{3}$/i.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return /^#[0-9a-f]{6}$/i.test(s) ? s : fallback;
};

export const hexToRgba = (hex: string, alpha: number): string => {
  const normalized = normalizeHex(hex, '#38bdf8');
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export const canvasToLonLat = ([x, y]: readonly [number, number]): [number, number] => [
  WINTER_DOMAIN.west + (x / CANVAS_WIDTH) * (WINTER_DOMAIN.east - WINTER_DOMAIN.west),
  WINTER_DOMAIN.north - (y / CANVAS_HEIGHT) * (WINTER_DOMAIN.north - WINTER_DOMAIN.south),
];

export const lonLatToCanvas = ([lon, lat]: readonly [number, number]): [number, number] => [
  ((lon - WINTER_DOMAIN.west) / (WINTER_DOMAIN.east - WINTER_DOMAIN.west)) * CANVAS_WIDTH,
  ((WINTER_DOMAIN.north - lat) / (WINTER_DOMAIN.north - WINTER_DOMAIN.south)) * CANVAS_HEIGHT,
];

export const polygonFromCanvas = (points: ReadonlyArray<readonly [number, number]>): Polygon => {
  const ring = points.map((point) => canvasToLonLat(point));
  ring.push(ring[0]);
  return { type: 'Polygon', coordinates: [ring] };
};

const outerRing = (geometry: Polygon): Position[] => geometry.coordinates?.[0] ?? [];

export const canvasPointsForArea = (area: WinterArea): Array<[number, number]> => {
  const ring = outerRing(area.geometry);
  const vertices = ring.length > 1 ? ring.slice(0, -1) : ring;
  return vertices.map((position) => lonLatToCanvas([position[0], position[1]]));
};

export const isValidPolygon = (geometry: unknown): geometry is Polygon => {
  if (!geometry || typeof geometry !== 'object') return false;
  const candidate = geometry as Polygon;
  if (candidate.type !== 'Polygon' || !Array.isArray(candidate.coordinates) || !candidate.coordinates.length) return false;
  const ring = candidate.coordinates[0];
  return Array.isArray(ring) && ring.length >= 4 && ring.every((position) =>
    Array.isArray(position)
    && position.length >= 2
    && Number.isFinite(position[0])
    && Number.isFinite(position[1])
    && Math.abs(position[0]) <= 180
    && Math.abs(position[1]) <= 90);
};

export const formatNum = (value: number | null | undefined): string => {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return String(Math.round(value * 1000) / 1000);
};

export const unitForMode = (mode: WinterLayerMode): string => (mode === 'probabilistic' ? '%' : 'in');

export const formatRange = (category: Pick<WinterCategory, 'min' | 'max'>, mode: WinterLayerMode): string => {
  const min = formatNum(category.min);
  const max = category.max === null || category.max === undefined ? null : formatNum(category.max);
  if (mode === 'probabilistic') return max === null ? `${min}%+` : `${min}-${max}%`;
  return max === null ? `${min}+ in` : `${min}-${max} in`;
};

export const formatWindowTime = (window: WinterWindow): string => {
  if (window.type === 'event') return window.starts || 'Time TBD';
  return `${window.starts || 'Start TBD'} - ${window.ends || 'End TBD'}`;
};

export const kindLabel = (layer: WinterLayer): string => (layer.kind === 'ice' ? 'Ice' : 'Snow');
export const modeLabel = (layer: WinterLayer): string => (layer.mode === 'probabilistic' ? 'Probabilistic' : 'Categorical');

export const getActiveWindow = (doc: WinterForecastDoc): WinterWindow | null =>
  doc.windows.find((window) => window.id === doc.activeWindowId) ?? null;

export const getActiveLayer = (doc: WinterForecastDoc): WinterLayer | null =>
  doc.layers.find((layer) => layer.id === doc.activeLayerId) ?? null;

export const getWindowById = (doc: WinterForecastDoc, id: string | null): WinterWindow | null =>
  id ? doc.windows.find((window) => window.id === id) ?? null : null;

export const getLayerById = (doc: WinterForecastDoc, id: string | null): WinterLayer | null =>
  id ? doc.layers.find((layer) => layer.id === id) ?? null : null;

export const findCategory = (
  layer: WinterLayer | null | undefined,
  categoryId: string | null | undefined,
): WinterCategory | null => layer?.categories.find((category) => category.id === categoryId) ?? null;

export const categoryColorForArea = (doc: WinterForecastDoc, area: WinterArea): string => {
  const layer = getLayerById(doc, area.layerId);
  const category = findCategory(layer, area.categoryId);
  return normalizeHex(category?.color, '#94a3b8');
};

export const areaLabel = (doc: WinterForecastDoc, area: WinterArea): string => {
  const layer = getLayerById(doc, area.layerId);
  const category = findCategory(layer, area.categoryId);
  if (!layer) return 'Area';
  return category ? `${category.label} (${layer.name})` : `${layer.name} (no category)`;
};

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
  points: Array<[number, number]>;
}

/** Visible areas for a window, bottom layer first so top layers draw over lower ones. */
export const getCanvasShapes = (doc: WinterForecastDoc, windowId: string | null): CanvasShape[] => {
  if (!windowId) return [];
  const orderedLayers = [...doc.layers].reverse();
  const shapes: CanvasShape[] = [];
  for (const layer of orderedLayers) {
    if (!layer.visible) continue;
    for (const area of doc.areas) {
      if (area.windowId !== windowId || area.layerId !== layer.id) continue;
      const category = findCategory(layer, area.categoryId);
      if (category) {
        shapes.push({
          areaId: area.id,
          layerId: layer.id,
          label: category.label,
          color: normalizeHex(category.color, '#94a3b8'),
          points: canvasPointsForArea(area),
        });
      } else {
        shapes.push({
          areaId: area.id,
          layerId: layer.id,
          label: layer.name,
          color: '#94a3b8',
          points: canvasPointsForArea(area),
        });
      }
    }
  }
  return shapes;
};

export const usedCategoriesForWindow = (doc: WinterForecastDoc, windowId: string): Array<{ layer: WinterLayer; category: WinterCategory; count: number }> => {
  const out: Array<{ layer: WinterLayer; category: WinterCategory; count: number }> = [];
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    const counts = new Map<string, number>();
    for (const area of doc.areas) {
      if (area.windowId === windowId && area.layerId === layer.id && area.categoryId) {
        counts.set(area.categoryId, (counts.get(area.categoryId) ?? 0) + 1);
      }
    }
    for (const category of layer.categories) {
      const count = counts.get(category.id) ?? 0;
      if (count > 0) out.push({ layer, category, count });
    }
  }
  return out;
};

export const isEmptyDoc = (doc: WinterForecastDoc): boolean =>
  doc.windows.length === 0
  && doc.layers.length === 0
  && doc.areas.length === 0
  && doc.timeline.length === 0;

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

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export const createBlankDoc = (): WinterForecastDoc => ({
  version: 1,
  title: '',
  activeWindowId: null,
  activeLayerId: null,
  windows: [],
  layers: [],
  areas: [],
  timeline: [],
  discussion: '',
});

export const createExampleDoc = (): WinterForecastDoc => ({
  version: 1,
  title: 'December 17-19 winter storm',
  activeWindowId: 'w1',
  activeLayerId: 'l1',
  windows: clone(SAMPLE_WINDOWS),
  layers: clone(SAMPLE_LAYERS),
  areas: SAMPLE_SHAPES.map(([id, windowId, layerId, categoryId, points]) => ({
    id,
    windowId,
    layerId,
    categoryId,
    geometry: polygonFromCanvas(points),
  })),
  timeline: clone(SAMPLE_TIMELINE),
  discussion: SAMPLE_DISCUSSION,
});

/* ---------------- Discussion/HTML + storage sanitization ---------------- */

export const sanitizeDiscussionHtml = (html: unknown): string => {
  const raw = String(html ?? '');
  if (!raw) return '';
  if (typeof DOMParser === 'undefined') return '';
  try {
    const doc = new DOMParser().parseFromString(`<div id="winter-discussion-root">${raw}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return '';
    root.querySelectorAll('script, style, iframe, object, embed, link, meta').forEach((node) => node.remove());
    root.querySelectorAll('*').forEach((element) => {
      Array.from(element.attributes).forEach((attribute) => {
        if (/^on/i.test(attribute.name) || attribute.name === 'srcdoc' || (attribute.name === 'href' && /^\s*javascript:/i.test(attribute.value))) {
          element.removeAttribute(attribute.name);
        }
      });
      if (element.tagName === 'A') element.removeAttribute('href');
    });
    return root.innerHTML;
  } catch {
    return '';
  }
};

const numberOr = (value: unknown, fallback: number | null): number | null => {
  if (value === null || value === undefined || value === '') return fallback === null ? null : fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : (fallback === null ? null : fallback);
};

/** Validates and re-keys an imported or stored JSON document; returns null if the shape is unusable. */
export const sanitizeWinterDoc = (raw: unknown): WinterForecastDoc | null => {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  if (source.format !== undefined && source.format !== WINTER_EXPORT_FORMAT) return null;
  if (!Array.isArray(source.windows) || !Array.isArray(source.layers)) return null;

  const windowMap = new Map<string, string>();
  const windows: WinterWindow[] = source.windows.map((item) => {
    const record = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const oldId = String(record.id ?? '');
    const id = newId('w');
    if (oldId) windowMap.set(oldId, id);
    return {
      id,
      name: String(record.name ?? 'Untitled window').slice(0, 80) || 'Untitled window',
      type: record.type === 'event' ? 'event' : 'period',
      starts: String(record.starts ?? record.start ?? 'Time TBD').slice(0, 80),
      ends: String(record.ends ?? record.end ?? '').slice(0, 80),
    };
  });

  const layerMap = new Map<string, string>();
  const categoryMap = new Map<string, string>();
  const layers: WinterLayer[] = source.layers.map((item) => {
    const record = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const oldId = String(record.id ?? '');
    const id = newId('l');
    if (oldId) layerMap.set(oldId, id);
    const kind = record.kind === 'ice' ? 'ice' : 'snow';
    const mode = record.mode === 'probabilistic' ? 'probabilistic' : 'categorical';
    const rawCategories = Array.isArray(record.categories) ? record.categories : [];
    const categories: WinterCategory[] = rawCategories.map((categoryItem) => {
      const categoryRecord = (categoryItem && typeof categoryItem === 'object' ? categoryItem : {}) as Record<string, unknown>;
      const oldCategoryId = String(categoryRecord.id ?? '');
      const categoryId = newId('c');
      if (oldCategoryId) categoryMap.set(`${oldId}::${oldCategoryId}`, categoryId);
      return {
        id: categoryId,
        label: String(categoryRecord.label ?? 'Category').slice(0, 60) || 'Category',
        color: normalizeHex(categoryRecord.color, '#38bdf8'),
        min: numberOr(categoryRecord.min, 0) ?? 0,
        max: numberOr(categoryRecord.max, null),
      };
    });
    const oldActiveCategory = String(record.activeCategoryId ?? '');
    const activeCategoryId = categoryMap.get(`${oldId}::${oldActiveCategory}`) ?? categories[0]?.id ?? null;
    return {
      id,
      name: String(record.name ?? 'Layer').slice(0, 80) || 'Layer',
      kind,
      mode,
      threshold: String(record.threshold ?? '').slice(0, 60),
      visible: record.visible !== false,
      activeCategoryId,
      categories,
    };
  });

  const areas: WinterArea[] = [];
  if (Array.isArray(source.areas)) {
    for (const item of source.areas) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const geometry = record.geometry;
      if (!isValidPolygon(geometry)) continue;
      const windowId = windowMap.get(String(record.windowId ?? ''));
      const layerId = layerMap.get(String(record.layerId ?? ''));
      if (!windowId || !layerId) continue;
      const oldLayerId = String(record.layerId ?? '');
      const oldCategoryId = String(record.categoryId ?? '');
      const categoryId = categoryMap.get(`${oldLayerId}::${oldCategoryId}`) ?? null;
      areas.push({
        id: newId('p'),
        windowId,
        layerId,
        categoryId,
        geometry: {
          type: 'Polygon',
          coordinates: geometry.coordinates.map((ring) =>
            ring.map((position) => [clamp(Number(position[0]), -180, 180), clamp(Number(position[1]), -90, 90)] as Position)),
        },
      });
    }
  }

  const timeline: WinterTimelineEntry[] = Array.isArray(source.timeline)
    ? source.timeline.map((item) => {
      const record = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const linked = String(record.windowId ?? '');
      return {
        id: newId('t'),
        time: String(record.time ?? 'Time TBD').slice(0, 80),
        title: String(record.title ?? 'Untitled entry').slice(0, 120),
        note: String(record.note ?? '').slice(0, 400),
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
    activeWindowId,
    activeLayerId,
    windows,
    layers,
    areas,
    timeline,
    discussion: sanitizeDiscussionHtml(source.discussion),
  };
};

export const parseStoredDoc = (raw: string | null): WinterForecastDoc | null => {
  if (!raw) return null;
  try {
    return sanitizeWinterDoc(JSON.parse(raw));
  } catch {
    return null;
  }
};

export const buildJsonExport = (doc: WinterForecastDoc): Record<string, unknown> => ({
  format: WINTER_EXPORT_FORMAT,
  version: 1,
  exportedAt: new Date().toISOString(),
  title: doc.title,
  activeWindowId: doc.activeWindowId,
  activeLayerId: doc.activeLayerId,
  windows: doc.windows,
  layers: doc.layers,
  areas: doc.areas,
  timeline: doc.timeline,
  discussion: doc.discussion,
});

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

/* ---------------- Standalone SVG export ---------------- */

const xmlEscape = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[character] as string));

const truncateText = (value: string, max: number): string => (value.length > max ? `${value.slice(0, max - 3)}...` : value);

export const buildLegendLines = (doc: WinterForecastDoc): Array<{ type: 'header' | 'category' | 'note'; text?: string; color?: string; label?: string; range?: string }> => {
  const lines: Array<{ type: 'header' | 'category' | 'note'; text?: string; color?: string; label?: string; range?: string }> = [];
  for (const layer of doc.layers.filter((item) => item.visible && item.categories.length > 0)) {
    lines.push({ type: 'header', text: `${layer.name} (${kindLabel(layer)} · ${modeLabel(layer)})` });
    for (const category of layer.categories) {
      lines.push({ type: 'category', color: normalizeHex(category.color, '#94a3b8'), label: category.label, range: formatRange(category, layer.mode) });
    }
  }
  if (lines.length === 0) lines.push({ type: 'note', text: 'No visible categories yet' });
  return lines;
};

/**
 * Builds a standalone SVG of the active window's map plus a legend made from
 * the user's visible layer categories. Designed to work offline in a data URL
 * for PNG conversion, so every style is inline and scoped to #winter-export.
 */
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
  const boxY = 70 + CANVAS_HEIGHT - 22 - boxHeight;

  const gridLines: string[] = [];
  for (let x = 100; x < CANVAS_WIDTH; x += 100) {
    gridLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${CANVAS_HEIGHT}"/>`);
  }
  for (let y = 75; y < CANVAS_HEIGHT; y += 75) {
    gridLines.push(`<line x1="0" y1="${y}" x2="${CANVAS_WIDTH}" y2="${y}"/>`);
  }

  const shapeMarkup = shapes.map((shape) => {
    const points = shape.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const centroid = shape.points.reduce((acc, [x, y]) => [acc[0] + x / shape.points.length, acc[1] + y / shape.points.length] as [number, number], [0, 0] as [number, number]);
    return `<polygon points="${points}" fill="${shape.color}" fill-opacity="0.62" stroke="rgba(15,23,42,0.55)" stroke-width="2"/>`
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
  return `<svg xmlns="http://www.w3.org/2000/svg" id="winter-export" viewBox="0 0 1000 700" width="1000" height="700" role="img" aria-label="Exported winter forecast map">
  <style>
    #winter-export text { font-family: Arial, Helvetica, sans-serif; }
  </style>
  <rect width="1000" height="700" fill="#ffffff"/>
  <text x="32" y="37" font-size="24" font-weight="700" fill="#0f172a">${xmlEscape(title)}</text>
  <text x="32" y="59" font-size="13" fill="#475569">${xmlEscape(truncateText(windowLabel, 86))}</text>
  <text x="968" y="35" text-anchor="end" font-size="15" font-weight="800" fill="#2563eb">GFC Winter</text>
  <text x="968" y="55" text-anchor="end" font-size="11" fill="#64748b">Forecaster's own call · ${xmlEscape(exportDate)}</text>
  <line x1="0" y1="70" x2="1000" y2="70" stroke="#e2e8f0" stroke-width="1"/>
  <g transform="translate(0,70)">
    <rect width="1000" height="600" fill="#eef2f6"/>
    <g stroke="#d7dfe8" stroke-width="1">${gridLines.join('')}</g>
    ${shapeMarkup}
    ${legend}
  </g>
</svg>`;
};
