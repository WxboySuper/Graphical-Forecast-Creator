import '../immerSetup';
import { current, isDraft, original } from 'immer';
import type { Feature } from 'geojson';

import type { OutlookData } from '../types/outlooks';
import type { CustomLayerCollection } from '../types/customProducts';
import { cloneJsonValue } from './cloneJsonValue';

/** Clones one GeoJSON feature without JSON serialization so history snapshots are cheaper. */
const cloneFeature = (feature: Feature): Feature => cloneJsonValue(feature);
const historyFeatureCloneCache = new WeakMap<object, Feature>();

/** True for objects and arrays that still need freezing. */
const isUnfrozenObject = (value: unknown): value is object => {
  if (!value) return false;
  return typeof value === 'object' && !Object.isFrozen(value);
};

/** Recursively freezes a freshly cloned JSON-like feature so cached history clones stay immutable. */
const deepFreezeFeature = <T>(value: T): T => {
  if (!isUnfrozenObject(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => deepFreezeFeature(item));
  } else {
    Object.values(value).forEach((item) => deepFreezeFeature(item));
  }
  return Object.freeze(value);
};

/**
 * Immer creates a fresh draft wrapper for each reducer invocation. Use the
 * stable base object as the cache key within one snapshot clone so duplicate
 * references inside the same snapshot stay deduplicated while separate
 * snapshots remain isolated from one another.
 */
const getFeatureCacheKey = (feature: Feature): object => {
  if (!isDraft(feature)) return feature;
  return original(feature) ?? feature;
};

/**
 * Returns the frozen immutable source feature when safe to cache across
 * history snapshots:
 * - Non-drafts must already be frozen.
 * - Immer drafts must have a frozen base object and remain unmodified
 *   (`current(feature) === base`, which is O(1) when unchanged).
 * Mutable or edited features return undefined so they are never aliased or
 * served stale across calls.
 */
const getImmutableFeatureSource = (feature: Feature): Feature | undefined => {
  if (!isDraft(feature)) {
    return Object.isFrozen(feature) ? feature : undefined;
  }
  const base = original(feature);
  if (!base) return undefined;
  if (!Object.isFrozen(base)) return undefined;
  return current(feature) === base ? base : undefined;
};

/** Clones a feature once per stable source identity within one isolated snapshot. */
const cloneFeatureCached = (feature: Feature, featureCloneCache: WeakMap<object, Feature>): Feature => {
  const cacheKey = getFeatureCacheKey(feature);
  const cached = featureCloneCache.get(cacheKey);
  if (cached) return cached;
  const cloned = cloneFeature(feature);
  featureCloneCache.set(cacheKey, cloned);
  return cloned;
};

/**
 * Clones a feature for read-only undo/redo history snapshots, reusing a
 * deep-frozen clone across sequential snapshots when the source feature is
 * immutable and unchanged.
 */
const cloneHistoryFeatureCached = (feature: Feature): Feature => {
  const immutableSource = getImmutableFeatureSource(feature);
  if (!immutableSource) return cloneFeature(feature);
  const cached = historyFeatureCloneCache.get(immutableSource);
  if (cached) return cached;
  const cloned = deepFreezeFeature(cloneFeature(immutableSource));
  historyFeatureCloneCache.set(immutableSource, cloned);
  return cloned;
};

/** Deep-clones one probability map using the supplied feature cloner. */
const cloneEntriesWith = (
  map: Map<string, Feature[]> | undefined,
  cloneOneFeature: (feature: Feature) => Feature,
): Map<string, Feature[]> | undefined => {
  if (!map) return undefined;
  return new Map(Array.from(map.entries(), ([probability, features]) => [
    probability,
    features.map(cloneOneFeature),
  ]));
};

/** Deep-clones one probability map without sharing mutable features across snapshots. */
export const cloneEntries = (map?: Map<string, Feature[]>): Map<string, Feature[]> | undefined => {
  const featureCloneCache = new WeakMap<object, Feature>();
  return cloneEntriesWith(map, (feature) => cloneFeatureCached(feature, featureCloneCache));
};

/** Deep-clones all outlook maps for a day so snapshots, versions, and restores remain isolated. */
export const cloneOutlookData = (data: OutlookData): OutlookData => {
  const featureCloneCache = new WeakMap<object, Feature>();
  const cloneOneFeature = (feature: Feature) => cloneFeatureCached(feature, featureCloneCache);
  return {
    tornado: cloneEntriesWith(data.tornado, cloneOneFeature),
    wind: cloneEntriesWith(data.wind, cloneOneFeature),
    hail: cloneEntriesWith(data.hail, cloneOneFeature),
    totalSevere: cloneEntriesWith(data.totalSevere, cloneOneFeature),
    categorical: cloneEntriesWith(data.categorical, cloneOneFeature),
    'day4-8': cloneEntriesWith(data['day4-8'], cloneOneFeature),
  };
};

/**
 * Deep-clones all outlook maps for read-only undo/redo history snapshots,
 * reusing deep-frozen clones for immutable unchanged features across edits.
 */
export const cloneHistoryOutlookData = (data: OutlookData): OutlookData => ({
  tornado: cloneEntriesWith(data.tornado, cloneHistoryFeatureCached),
  wind: cloneEntriesWith(data.wind, cloneHistoryFeatureCached),
  hail: cloneEntriesWith(data.hail, cloneHistoryFeatureCached),
  totalSevere: cloneEntriesWith(data.totalSevere, cloneHistoryFeatureCached),
  categorical: cloneEntriesWith(data.categorical, cloneHistoryFeatureCached),
  'day4-8': cloneEntriesWith(data['day4-8'], cloneHistoryFeatureCached),
});

/** Deep-clones custom layer metadata for an isolated history snapshot. */
export const cloneCustomLayers = (
  customLayers?: CustomLayerCollection,
): CustomLayerCollection | undefined => (customLayers ? cloneJsonValue(customLayers) : undefined);

/** Lifecycle transitions preserve stored custom content even while its editor is hidden. */
export const cloneIntegratedCustomLayers = (
  customLayers?: CustomLayerCollection,
): CustomLayerCollection | undefined => cloneCustomLayers(customLayers);
