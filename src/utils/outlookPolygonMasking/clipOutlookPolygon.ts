import { area, featureCollection, intersect } from '@turf/turf';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import { finalizeLandMaskIntersect } from './finalizeLandMaskIntersect';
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

  return finalizeLandMaskIntersect(outlook, clipped, strategy);
};
