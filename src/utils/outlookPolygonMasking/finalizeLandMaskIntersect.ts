import { area, cleanCoords } from '@turf/turf';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import { dropDegenerateClipRings } from './dropDegenerateClipRings';
import type { ClipOutlookResult, LandMaskFeature, LandMaskStrategy } from './types';

type OutlookFeature = Feature<Polygon | MultiPolygon>;
type ClippedFeature = Feature<Polygon | MultiPolygon>;

/** Post-intersect sanitization and clean-up shared by `clipOutlookToLandMask`. */
export const finalizeLandMaskIntersect = (
  outlook: OutlookFeature,
  clipped: ClippedFeature,
  strategy: LandMaskStrategy,
): ClipOutlookResult => {
  const originalArea = area(outlook);
  if (originalArea <= 0) {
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