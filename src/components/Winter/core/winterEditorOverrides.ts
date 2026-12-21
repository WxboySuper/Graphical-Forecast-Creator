/** Keeps editor-only layer overrides in step with layer edits. */
import type { ActiveCategoryOverrides, ThresholdOverrides } from './winterEditorTypes';
import type { WinterLayer } from './winterTypes';

/** Captures editor-only layer fields from a legacy document. */
export const editorOverridesFromLayers = (layers: WinterLayer[]): {
  activeCategories: ActiveCategoryOverrides;
  thresholds: ThresholdOverrides;
} => ({
  activeCategories: Object.fromEntries(layers.map((layer) => [layer.id, layer.activeCategoryId])),
  thresholds: Object.fromEntries(layers.map((layer) => [layer.id, layer.threshold])),
});

const pruneOverrides = <T,>(overrides: Record<string, T>, layers: WinterLayer[]): Record<string, T> => {
  const ids = new Set(layers.map((layer) => layer.id));
  return Object.fromEntries(Object.entries(overrides).filter(([layerId]) => ids.has(layerId)));
};

const overrideChanged = <T,>(current: T | undefined, next: T): boolean =>
  current === undefined || current !== next;

const setOverride = <T,>(overrides: Record<string, T>, key: string, value: T): void => {
  Object.defineProperty(overrides, key, { value, enumerable: true, configurable: true, writable: true });
};

const syncActiveCategories = (
  current: ActiveCategoryOverrides,
  currentLayers: WinterLayer[],
  nextLayers: WinterLayer[],
): ActiveCategoryOverrides => {
  const currentById = new Map(currentLayers.map((layer) => [layer.id, layer]));
  const next = { ...current };
  for (const layer of nextLayers) {
    if (overrideChanged(currentById.get(layer.id)?.activeCategoryId, layer.activeCategoryId)) {
      setOverride(next, layer.id, layer.activeCategoryId);
    }
  }
  return pruneOverrides(next, nextLayers);
};

const syncThresholds = (
  current: ThresholdOverrides,
  currentLayers: WinterLayer[],
  nextLayers: WinterLayer[],
): ThresholdOverrides => {
  const currentById = new Map(currentLayers.map((layer) => [layer.id, layer]));
  const next = { ...current };
  for (const layer of nextLayers) {
    if (overrideChanged(currentById.get(layer.id)?.threshold, layer.threshold)) {
      setOverride(next, layer.id, layer.threshold);
    }
  }
  return pruneOverrides(next, nextLayers);
};

/** Keeps editor overrides in step with the layers the editor just wrote. */
export const syncOverridesWithEdit = (
  activeCategories: ActiveCategoryOverrides,
  thresholds: ThresholdOverrides,
  currentLayers: WinterLayer[],
  nextLayers: WinterLayer[],
): { activeCategories: ActiveCategoryOverrides; thresholds: ThresholdOverrides } => ({
  activeCategories: syncActiveCategories(activeCategories, currentLayers, nextLayers),
  thresholds: syncThresholds(thresholds, currentLayers, nextLayers),
});
