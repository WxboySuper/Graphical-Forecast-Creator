/**
 * Load-time migration for generated categorical areas (`derivedFrom:
 * 'auto-generated'`). Automatic generation writes that marker, and copies or
 * rollovers downgrade it to 'copied'. A saved cycle can still carry the marker on
 * a day with no probabilistic source, from before those copy rules existed. Such
 * a day cannot regenerate its areas, so they become ordinary content here.
 *
 * The migration is a pure function of the loaded data. It keeps no session state,
 * so it does not depend on which hook instance is mounted and survives undo and
 * redo. Every path that brings a cycle into the store calls it once.
 */
import type { DayType, ForecastCycle, OutlookData } from '../types/outlooks';

const GENERATED_MARKER = 'auto-generated';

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
 * Drops the generated marker from categorical areas on a day with no probabilistic
 * source. Days with a source keep their markers, so derivation still owns them.
 * Returns the same object when nothing changes.
 */
export const migrateLegacyGeneratedOutlook = (data: OutlookData, day: DayType | number): OutlookData => {
  if (hasProbabilisticSource(data, day)) return data;
  const categorical = data.categorical;
  if (!(categorical instanceof Map)) return data;

  let changed = false;
  const migrated = new Map<string, GeoJSON.Feature[]>();
  categorical.forEach((features, probability) => {
    migrated.set(probability, features.map((feature) => {
      if (feature.properties?.derivedFrom !== GENERATED_MARKER) return feature;
      changed = true;
      const properties = { ...feature.properties };
      delete properties.derivedFrom;
      return { ...feature, properties };
    }));
  });
  return changed ? { ...data, categorical: migrated } : data;
};

/** Applies `migrateLegacyGeneratedOutlook` to every day of a cycle. Returns the same cycle when nothing changes. */
export const migrateLegacyGeneratedCategorical = (cycle: ForecastCycle): ForecastCycle => {
  if (!cycle?.days || typeof cycle.days !== 'object') return cycle;

  let changed = false;
  const days: ForecastCycle['days'] = { ...cycle.days };
  // Object.keys yields strings; the source check compares day numbers.
  (Object.keys(cycle.days) as string[]).forEach((key) => {
    const day = Number(key) as DayType;
    const dayData = cycle.days[day];
    if (!dayData) return;
    const data = migrateLegacyGeneratedOutlook(dayData.data, day);
    if (data === dayData.data) return;
    changed = true;
    days[day] = { ...dayData, data };
  });
  return changed ? { ...cycle, days } : cycle;
};
