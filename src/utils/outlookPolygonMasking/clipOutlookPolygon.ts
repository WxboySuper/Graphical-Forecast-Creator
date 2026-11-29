import { area, cleanCoords, featureCollection, intersect } from '@turf/turf';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import { dropDegenerateClipRings } from './dropDegenerateClipRings';
import type { ClipOutlookResult, LandMaskFeature, LandMaskStrategy } from './types';

type OutlookFeature = Feature<Polygon | MultiPolygon>;

/**
 * Prototype A — geometry mutation path: intersect an outlook polygon with a land mask.
 * Persist the returned geometry when `MaskPersistence` is `mutate-geometry`.
 */
export const clipOutlookToLandMask = (
  outlook: OutlookFeature,
  landMask: LandMaskFeature,
  strategy: LandMaskStrategy,
): ClipOutlookResult => {
  const originalArea = area(outlook);
  if (originalArea <= 0) {
    return { feature: null, removedAreaRatio: 1, strategy };
  }

  const clipped = intersect(featureCollection([outlook, landMask]));
  if (!clipped) {
    return { feature: null, removedAreaRatio: 1, strategy };
  }

  const geometryBeforeClean = dropDegenerateClipRings(clipped.geometry);
  if (!geometryBeforeClean) {
    return { feature: null, removedAreaRatio: 1, strategy };
  }

  const cleaned = cleanCoords({
    ...clipped,
    geometry: geometryBeforeClean,
  }) as LandMaskFeature;

  const geometryAfterClean = dropDegenerateClipRings(cleaned.geometry);
  if (!geometryAfterClean) {
    return { feature: null, removedAreaRatio: 1, strategy };
  }

  const feature = { ...cleaned, geometry: geometryAfterClean } as LandMaskFeature;
  const clippedArea = area(feature);
  const removedAreaRatio = Math.max(0, Math.min(1, 1 - clippedArea / originalArea));

  return {
    feature,
    removedAreaRatio,
    strategy,
  };
};
