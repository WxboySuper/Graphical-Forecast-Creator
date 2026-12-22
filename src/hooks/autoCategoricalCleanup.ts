/**
 * Cleanup for categorical areas that automatic generation left behind. A day
 * with no probabilistic polygons cannot own generated areas, so any it still
 * holds are stale or content the user owns now:
 *
 * - Areas this editing session derived are removed. They came from a source
 *   that is gone, for example after the last polygon was deleted.
 * - Other generated-marked areas, such as legacy saved copies or areas copied in
 *   from another day, become ordinary content. The marker is dropped so the
 *   editor lets the user edit or delete them.
 *
 * Manual TSTM and imported categorical areas are never generated and are never
 * changed here.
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

const isGenerated = (feature: GeoJSON.Feature): boolean =>
  feature.properties?.derivedFrom === 'auto-generated';

const withoutGeneratedMarker = (feature: GeoJSON.Feature): GeoJSON.Feature => {
  const { derivedFrom: _marker, ...properties } = feature.properties ?? {};
  return { ...feature, properties };
};

/**
 * Drops generated features this session derived (`sessionDerived` holds the
 * exact feature objects the hook committed) and downgrades any other generated
 * feature to ordinary content. Returns null when nothing changes, so callers can
 * skip a no-op dispatch.
 */
export const cleanStaleGeneratedCategorical = (
  categorical: Map<string, GeoJSON.Feature[]>,
  sessionDerived: WeakSet<object>
): Map<string, GeoJSON.Feature[]> | null => {
  let changed = false;
  const next = new Map<string, GeoJSON.Feature[]>();
  categorical.forEach((features, probability) => {
    const kept: GeoJSON.Feature[] = [];
    features.forEach((feature) => {
      if (!isGenerated(feature)) {
        kept.push(feature);
        return;
      }
      changed = true;
      if (sessionDerived.has(feature)) return;
      kept.push(withoutGeneratedMarker(feature));
    });
    if (kept.length > 0) {
      next.set(probability, kept);
    }
  });
  return changed ? next : null;
};

/**
 * Applies `cleanStaleGeneratedCategorical` and clears the recovery error that
 * described the generated areas. The error is cleared even when no generated
 * area exists, because a first derivation can fail before it produces any.
 */
export const clearStaleGeneratedCategorical = (
  dispatch: ReturnType<typeof useDispatch>,
  categorical: OutlookData['categorical'],
  currentError: string | null,
  sessionDerived: WeakSet<object>
): void => {
  const next = categorical instanceof Map ? cleanStaleGeneratedCategorical(categorical, sessionDerived) : null;
  if (next) {
    dispatch(applyAutoCategoricalSync({ map: next }));
  }
  if (next || currentError !== null) {
    dispatch(setAutoCategoricalError(null));
  }
};
