/**
 * Cleanup for categorical areas that automatic generation left behind. A day
 * with no probabilistic polygons cannot own generated areas, so any generated
 * area it still holds is stale, for example after its last source polygon was
 * deleted. Manual TSTM and imported categorical areas are not generated and are
 * never removed here. Legacy generated areas on a loaded day with no source are
 * migrated to ordinary content when the cycle loads (see
 * `utils/categoricalLegacyMigration`), so they never reach this cleanup.
 */
import type { useDispatch } from 'react-redux';
import { applyAutoCategoricalSync, clearAutoCategoricalErrorForDay } from '../store/forecastSlice';
import type { OutlookData } from '../types/outlooks';

export { hasProbabilisticSource } from '../utils/categoricalLegacyMigration';

/**
 * Removes only generated categorical features (derivedFrom 'auto-generated').
 * Returns null when nothing generated is present, so callers can skip a no-op dispatch.
 */
export const removeGeneratedCategorical = (
  categorical: Map<string, GeoJSON.Feature[]>
): Map<string, GeoJSON.Feature[]> | null => {
  let removed = false;
  const kept = new Map<string, GeoJSON.Feature[]>();
  categorical.forEach((features, probability) => {
    const manual = features.filter((feature) => {
      if (feature.properties?.derivedFrom === 'auto-generated') {
        removed = true;
        return false;
      }
      return true;
    });
    if (manual.length > 0) {
      kept.set(probability, manual);
    }
  });
  return removed ? kept : null;
};

/**
 * Clears generated areas whose source is gone on the given day, and the recovery
 * error when it describes that day. The error is cleared even when no generated
 * area exists, because a first derivation can fail before it produces any. An
 * error for a different day is left alone: its own day owns it.
 */
export const clearStaleGeneratedCategorical = (
  dispatch: ReturnType<typeof useDispatch>,
  categorical: OutlookData['categorical'],
  currentDay: number
): void => {
  const kept = categorical instanceof Map ? removeGeneratedCategorical(categorical) : null;
  if (kept) {
    dispatch(applyAutoCategoricalSync({ map: kept }));
  }
  dispatch(clearAutoCategoricalErrorForDay(currentDay));
};
