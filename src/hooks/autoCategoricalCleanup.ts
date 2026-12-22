/**
 * Cleanup for categorical areas that automatic generation left behind. When this
 * session removes a day's last probabilistic polygon, that day's generated areas
 * and the recovery error are stale. Generated-looking areas on a day that never
 * had a session source (saved before #2310, copied across day groups) are user
 * content and are kept. Manual TSTM and imported categorical areas are never
 * removed here.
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
 * Clears the recovery error and, only when `sourceWentAway` is true, the
 * generated areas it described. `sourceWentAway` means this editing session saw
 * the day's probabilistic source go away: the last polygon was deleted, an edit
 * was undone, and so on. A loaded or newly selected day with no source is not
 * enough. Its generated-looking areas may be legacy copies that are user content.
 * The error is cleared even when no generated area exists, because a first
 * derivation can fail before it produces any.
 */
export const clearStaleGeneratedCategorical = (
  dispatch: ReturnType<typeof useDispatch>,
  categorical: OutlookData['categorical'],
  currentError: string | null,
  sourceWentAway: boolean
): void => {
  const kept = sourceWentAway && categorical instanceof Map
    ? removeGeneratedCategorical(categorical)
    : null;
  if (kept) {
    dispatch(applyAutoCategoricalSync({ map: kept }));
  }
  if (kept || currentError !== null) {
    dispatch(setAutoCategoricalError(null));
  }
};
