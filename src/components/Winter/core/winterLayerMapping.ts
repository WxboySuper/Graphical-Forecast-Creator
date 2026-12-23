/** Maps layer and category shapes between the legacy editor and the stored Winter forecast. */
import type { WinterCategory as StoredCategory, WinterLayer as StoredLayer } from '../../../types/winter';
import type { ActiveCategoryOverrides, ThresholdOverrides } from './winterEditorTypes';
import { normalizeHex } from './winterModel';
import type { WinterCategory, WinterLayer } from './winterTypes';

const sameNumbers = (left: number[], right: number[]): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index]);

/** Pulls the numeric threshold values out of the editor's free-text label. */
export const parseThresholds = (value: string): number[] =>
  (value.match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g) ?? []).map(Number).filter(Number.isFinite);

/** Builds the editor's threshold label for values that came from a stored forecast. */
export const formatThresholds = (thresholds: number[]): string => thresholds.join(', ');

const toStoredCategory = (category: WinterCategory): StoredCategory => ({
  id: category.id,
  label: category.label,
  color: normalizeHex(category.color, '#38bdf8'),
  minAmount: category.min,
  maxAmount: category.max,
});

const layerThresholds = (layer: WinterLayer): number[] =>
  (layer.mode === 'probabilistic' && layer.thresholds !== undefined
    ? layer.thresholds
    : parseThresholds(layer.threshold)).filter(Number.isFinite);

const toStoredThresholds = (layer: WinterLayer, previous: StoredLayer | undefined): number[] => {
  const parsed = layerThresholds(layer);
  return previous && sameNumbers(parsed, previous.thresholds) ? previous.thresholds : parsed;
};

const toStoredLayer = (layer: WinterLayer, previous: StoredLayer | undefined): StoredLayer => ({
  id: layer.id,
  windowId: previous?.windowId ?? null,
  name: layer.name,
  precipitationType: layer.kind,
  displayMode: layer.mode,
  categories: layer.categories.map(toStoredCategory),
  thresholds: toStoredThresholds(layer, previous),
  visible: layer.visible,
});

/** Maps legacy editor layers to stored layers while keeping stored-only fields by id. */
export const legacyLayersToStored = (layers: WinterLayer[], previous: StoredLayer[]): StoredLayer[] => {
  const previousById = new Map(previous.map((layer) => [layer.id, layer]));
  return layers.map((layer) => toStoredLayer(layer, previousById.get(layer.id)));
};

const toLegacyCategory = (category: StoredCategory): WinterCategory => ({
  id: category.id,
  label: category.label,
  color: normalizeHex(category.color, '#38bdf8'),
  min: category.minAmount,
  max: category.maxAmount,
});

const hasCategory = (layer: StoredLayer, categoryId: string): boolean =>
  layer.categories.some((category) => category.id === categoryId);

const resolveActiveCategoryId = (layer: StoredLayer, activeCategories: ActiveCategoryOverrides): string | null => {
  if (!Object.prototype.hasOwnProperty.call(activeCategories, layer.id)) return layer.categories[0]?.id ?? null;
  const requested = activeCategories[layer.id];
  if (requested === null) return null;
  if (requested && hasCategory(layer, requested)) return requested;
  return layer.categories[0]?.id ?? null;
};

const thresholdOverrideApplies = (layer: StoredLayer, override: string): boolean => {
  if (layer.displayMode === 'probabilistic') return true;
  return sameNumbers(parseThresholds(override), layer.thresholds);
};

const fallbackThresholdLabel = (layer: StoredLayer): string => {
  if (layer.displayMode === 'probabilistic') return '';
  return formatThresholds(layer.thresholds);
};

const resolveThresholdLabel = (layer: StoredLayer, thresholdOverrides: ThresholdOverrides): string => {
  const override = Object.prototype.hasOwnProperty.call(thresholdOverrides, layer.id)
    ? thresholdOverrides[layer.id]
    : undefined;
  if (override !== undefined && thresholdOverrideApplies(layer, override)) return override;
  return fallbackThresholdLabel(layer);
};

const toLegacyLayer = (
  layer: StoredLayer,
  activeCategories: ActiveCategoryOverrides,
  thresholdOverrides: ThresholdOverrides,
): WinterLayer => ({
  id: layer.id,
  name: layer.name,
  kind: layer.precipitationType,
  mode: layer.displayMode,
  threshold: resolveThresholdLabel(layer, thresholdOverrides),
  ...(layer.displayMode === 'probabilistic' ? { thresholds: layer.thresholds } : {}),
  visible: layer.visible,
  activeCategoryId: resolveActiveCategoryId(layer, activeCategories),
  categories: layer.categories.map(toLegacyCategory),
});

/** Projects stored layers into the legacy editor shape using editor-only overrides. */
export const storedLayersToLegacy = (
  layers: StoredLayer[],
  activeCategories: ActiveCategoryOverrides,
  thresholdOverrides: ThresholdOverrides,
): WinterLayer[] => layers.map((layer) => toLegacyLayer(layer, activeCategories, thresholdOverrides));
