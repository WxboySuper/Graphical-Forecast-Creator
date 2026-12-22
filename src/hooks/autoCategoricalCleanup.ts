/**
 * Cleanup for categorical areas that automatic generation left behind. When a
 * day has no probabilistic polygons left, generated areas and their recovery
 * error are stale. Manual TSTM and imported categorical areas are not generated
 * and are never removed here.
 */
import type { useDispatch } from 'react-redux';
import { applyAutoCategoricalSync, setAutoCategoricalError } from '../store/forecastSlice';
import type { OutlookData } from '../types/outlooks';

/** Returns whether the day has probabilistic polygons that automatic categorical generation reads. */
export const hasProbabilisticSource = (outlooks: OutlookData, currentDay: number): boolean => {
  if (currentDay === 1 || currentDay === 2) {
    return ['tornado', 'wind', 'hail'].some((type) => {
      const map = outlooks[type as keyof typeof outlooks];
      return map instanceof Map && map.size > 0;
    });
  }
  if (currentDay === 3) {
    return outlooks.totalSevere instanceof Map ? outlooks.totalSevere.size > 0 : false;
  }
  return false;
};

/**
 * Removes only generated categorical features (derivedFrom 'auto-generated')
 * that were not copied from another day.
 * Returns null when nothing generated is present, so callers can skip a no-op dispatch.
 */
export const removeGeneratedCategorical = (
  categorical: Map<string, GeoJSON.Feature[]>
): Map<string, GeoJSON.Feature[]> | null => {
  let removed = false;
  const kept = new Map<string, GeoJSON.Feature[]>();
  categorical.forEach((features, probability) => {
    const manual = features.filter((feature) => {
      // A copied area keeps derivedFrom 'auto-generated' but is not stale: its
      // source day is elsewhere, so only the copy tag marks it as deliberate.
      if (feature.properties?.derivedFrom === 'auto-generated' && feature.properties?.copiedFromDay === undefined) {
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
 * Clears generated areas whose source is gone, and the recovery error that
 * described them. The error is cleared even when no generated area exists,
 * because a first derivation can fail before it produces any.
 */
export const clearStaleGeneratedCategorical = (
  dispatch: ReturnType<typeof useDispatch>,
  categorical: OutlookData['categorical'],
  currentError: string | null
): void => {
  const kept = categorical instanceof Map ? removeGeneratedCategorical(categorical) : null;
  if (kept) {
    dispatch(applyAutoCategoricalSync({ map: kept }));
  }
  if (kept || currentError !== null) {
    dispatch(setAutoCategoricalError(null));
  }
};
