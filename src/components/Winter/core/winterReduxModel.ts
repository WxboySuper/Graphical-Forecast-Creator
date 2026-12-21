/**
 * Translates between the Winter editor's legacy document shapes and the
 * stored `WinterForecast` contract in `src/types/winter.ts`. The Redux slice
 * owns layers, categories, and areas; editor-only values (active category,
 * free-text threshold label, selections) stay on the UI side and are projected
 * back when the legacy components read the document.
 */
import type { Polygon } from 'geojson';
import type {
  WinterArea as StoredArea,
  WinterCategory as StoredCategory,
  WinterForecast,
  WinterLayer as StoredLayer,
  WinterTimelineEntry as StoredTimelineEntry,
  WinterTimeWindow as StoredWindow,
} from '../../../types/winter';
import { normalizeHex } from './winterModel';
import type {
  WinterArea,
  WinterCategory,
  WinterForecastDoc,
  WinterLayer,
  WinterTimelineEntry,
  WinterWindow,
} from './winterTypes';

export interface WinterEditorFields {
  title: string;
  activeWindowId: string | null;
  activeLayerId: string | null;
  windows: WinterWindow[];
  timeline: WinterTimelineEntry[];
  discussion: string;
}

export type ActiveCategoryOverrides = Record<string, string | null>;
export type ThresholdOverrides = Record<string, string>;

/** Deep equality for plain JSON-shaped values. */
export const isEqual = (left: unknown, right: unknown): boolean => {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => isEqual(item, right[index]));
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every((key) =>
      Object.prototype.hasOwnProperty.call(right, key)
      && isEqual((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]));
  }
  return false;
};

const sameNumbers = (left: number[], right: number[]): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index]);

/** Pulls the numeric threshold values out of the editor's free-text label. */
export const parseThresholds = (value: string): number[] =>
  (value.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number).filter(Number.isFinite);

/** Builds the editor's threshold label for values that came from a stored forecast. */
export const formatThresholds = (thresholds: number[]): string => thresholds.join(', ');

/** Maps legacy editor layers to stored layers while keeping stored-only fields by id. */
export const legacyLayersToStored = (layers: WinterLayer[], previous: StoredLayer[]): StoredLayer[] =>
  layers.map((layer) => {
    const previousLayer = previous.find((item) => item.id === layer.id);
    const previousCategories = new Map((previousLayer?.categories ?? []).map((category) => [category.id, category]));
    const categories: StoredCategory[] = layer.categories.map((category) => {
      const previousCategory = previousCategories.get(category.id);
      const keepOpenMin = previousCategory?.minAmount === null
        && category.min === 0
        && category.max === previousCategory.maxAmount;
      return {
        id: category.id,
        label: category.label,
        color: normalizeHex(category.color, '#38bdf8'),
        minAmount: keepOpenMin ? null : category.min,
        maxAmount: category.max,
      };
    });
    const parsedThresholds = parseThresholds(layer.threshold);
    const thresholds = previousLayer && sameNumbers(parsedThresholds, previousLayer.thresholds)
      ? previousLayer.thresholds
      : parsedThresholds;
    return {
      id: layer.id,
      windowId: previousLayer?.windowId ?? null,
      name: layer.name,
      precipitationType: layer.kind,
      displayMode: layer.mode,
      categories,
      thresholds,
      visible: layer.visible,
    };
  });

const isPolygonArea = (area: StoredArea): area is StoredArea & { geometry: Polygon } => area.geometry.type === 'Polygon';

/** Projects stored polygon areas into the legacy editor shape. MultiPolygons stay in Redux only. */
export const storedAreasToLegacy = (areas: StoredArea[]): WinterArea[] =>
  areas.filter(isPolygonArea).map((area) => ({
    id: area.id,
    windowId: area.windowId ?? '',
    layerId: area.layerId,
    categoryId: area.categoryId,
    geometry: area.geometry,
  }));

/** Maps legacy editor areas to stored areas, preserving stored-only fields and MultiPolygons. */
export const legacyAreasToStored = (
  areas: WinterArea[],
  previous: StoredArea[],
  now = new Date().toISOString(),
): StoredArea[] => {
  const previousById = new Map(previous.map((area) => [area.id, area]));
  const mapped = areas.map((area) => {
    const previousArea = previousById.get(area.id);
    const windowId = area.windowId === '' ? null : area.windowId;
    const changed = !previousArea
      || previousArea.layerId !== area.layerId
      || previousArea.windowId !== windowId
      || previousArea.categoryId !== area.categoryId
      || !isEqual(previousArea.geometry, area.geometry);
    return {
      id: area.id,
      layerId: area.layerId,
      windowId,
      categoryId: area.categoryId,
      threshold: previousArea?.threshold ?? null,
      geometry: area.geometry,
      createdAt: previousArea?.createdAt ?? now,
      updatedAt: changed ? now : (previousArea?.updatedAt ?? now),
    };
  });
  return [...mapped, ...previous.filter((area) => !isPolygonArea(area))];
};

/** Projects stored layers into the legacy editor shape using editor-only overrides. */
export const storedLayersToLegacy = (
  layers: StoredLayer[],
  activeCategories: ActiveCategoryOverrides,
  thresholdOverrides: ThresholdOverrides,
): WinterLayer[] =>
  layers.map((layer) => {
    const categories: WinterCategory[] = layer.categories.map((category) => ({
      id: category.id,
      label: category.label,
      color: normalizeHex(category.color, '#38bdf8'),
      min: category.minAmount ?? 0,
      max: category.maxAmount,
    }));
    const hasActiveOverride = Object.prototype.hasOwnProperty.call(activeCategories, layer.id);
    const requestedActive = hasActiveOverride ? activeCategories[layer.id] : undefined;
    const activeCategoryId = requestedActive === null
      ? null
      : (requestedActive && layer.categories.some((category) => category.id === requestedActive)
        ? requestedActive
        : (layer.categories[0]?.id ?? null));
    const thresholdOverride = thresholdOverrides[layer.id];
    const threshold = thresholdOverride !== undefined
      && sameNumbers(parseThresholds(thresholdOverride), layer.thresholds)
      ? thresholdOverride
      : formatThresholds(layer.thresholds);
    return {
      id: layer.id,
      name: layer.name,
      kind: layer.precipitationType,
      mode: layer.displayMode,
      threshold,
      visible: layer.visible,
      activeCategoryId,
      categories,
    };
  });

/** Builds the stored forecast for a legacy document, keeping only valid stored fields. */
export const legacyDocToStoredForecast = (
  doc: WinterForecastDoc,
  previous: WinterForecast,
  preservePrevious = true,
): WinterForecast => ({
  windows: [],
  layers: legacyLayersToStored(doc.layers, preservePrevious ? previous.layers : []),
  areas: legacyAreasToStored(doc.areas, preservePrevious ? previous.areas : []),
  timeline: [],
  discussion: doc.discussion.slice(0, 50000),
  amountUnit: previous.amountUnit,
});

/** Builds editor fields from a stored forecast when no legacy draft exists. */
export const storedForecastToLegacyFields = (forecast: WinterForecast): WinterEditorFields => ({
  title: '',
  activeWindowId: forecast.windows[0]?.id ?? null,
  activeLayerId: forecast.layers[0]?.id ?? null,
  windows: forecast.windows.map((window: StoredWindow): WinterWindow => ({
    id: window.id,
    name: window.name,
    type: window.kind,
    starts: window.startsAt,
    ends: window.kind === 'event' ? '' : window.endsAt,
  })),
  timeline: forecast.timeline.map((entry: StoredTimelineEntry): WinterTimelineEntry => ({
    id: entry.id,
    time: entry.at,
    title: entry.title,
    note: entry.detail ?? '',
    windowId: entry.windowId,
  })),
  discussion: forecast.discussion,
});

/** Captures editor-only layer fields from a legacy document. */
export const editorOverridesFromLayers = (layers: WinterLayer[]): {
  activeCategories: ActiveCategoryOverrides;
  thresholds: ThresholdOverrides;
} => ({
  activeCategories: Object.fromEntries(layers.map((layer) => [layer.id, layer.activeCategoryId])),
  thresholds: Object.fromEntries(layers.map((layer) => [layer.id, layer.threshold])),
});

/** Keeps editor overrides in step with the layers the editor just wrote. */
export const syncOverridesWithEdit = (
  activeCategories: ActiveCategoryOverrides,
  thresholds: ThresholdOverrides,
  currentLayers: WinterLayer[],
  nextLayers: WinterLayer[],
): { activeCategories: ActiveCategoryOverrides; thresholds: ThresholdOverrides } => {
  const currentById = new Map(currentLayers.map((layer) => [layer.id, layer]));
  const nextActive: ActiveCategoryOverrides = { ...activeCategories };
  const nextThresholds: ThresholdOverrides = { ...thresholds };
  for (const layer of nextLayers) {
    const current = currentById.get(layer.id);
    if (!current || current.activeCategoryId !== layer.activeCategoryId) {
      nextActive[layer.id] = layer.activeCategoryId;
    }
    if (!current || current.threshold !== layer.threshold) {
      nextThresholds[layer.id] = layer.threshold;
    }
  }
  const nextIds = new Set(nextLayers.map((layer) => layer.id));
  for (const layerId of Object.keys(nextActive)) {
    if (!nextIds.has(layerId)) delete nextActive[layerId];
  }
  for (const layerId of Object.keys(nextThresholds)) {
    if (!nextIds.has(layerId)) delete nextThresholds[layerId];
  }
  return { activeCategories: nextActive, thresholds: nextThresholds };
};

/** Builds the legacy document the existing Winter components render from Redux state. */
export const projectWinterDoc = (
  editor: WinterEditorFields,
  forecast: WinterForecast,
  activeCategories: ActiveCategoryOverrides,
  thresholds: ThresholdOverrides,
): WinterForecastDoc => ({
  version: 1,
  title: editor.title,
  activeWindowId: editor.activeWindowId,
  activeLayerId: editor.activeLayerId,
  windows: editor.windows,
  layers: storedLayersToLegacy(forecast.layers, activeCategories, thresholds),
  areas: storedAreasToLegacy(forecast.areas),
  timeline: editor.timeline,
  discussion: editor.discussion,
});

/** Extracts the legacy editor fields from a document. */
export const editorFieldsFromDoc = (doc: WinterForecastDoc): WinterEditorFields => ({
  title: doc.title,
  activeWindowId: doc.activeWindowId,
  activeLayerId: doc.activeLayerId,
  windows: doc.windows,
  timeline: doc.timeline,
  discussion: doc.discussion,
});
