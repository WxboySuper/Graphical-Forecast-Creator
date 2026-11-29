import { area, cleanCoords } from '@turf/turf';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import type { ClipOutlookResult, LandMaskFeature, LandMaskStrategy } from './types';

type OutlookFeature = Feature<Polygon | MultiPolygon>;
type ClippedFeature = Feature<Polygon | MultiPolygon>;

/** Pre-GFC-WEB-1C land-mask clip finalization (`origin/main` / `stable/2.x`). */
export const finalizeLandMaskIntersectLegacy = (
  outlook: OutlookFeature,
  clipped: ClippedFeature,
  strategy: LandMaskStrategy,
): ClipOutlookResult => {
  const originalArea = area(outlook);
  if (originalArea <= 0) {
    return { feature: null, removedAreaRatio: 1, strategy };
  }

  const cleaned = cleanCoords(clipped) as LandMaskFeature;
  const clippedArea = area(cleaned);
  const removedAreaRatio = Math.max(0, Math.min(1, 1 - clippedArea / originalArea));

  return {
    feature: cleaned,
    removedAreaRatio,
    strategy,
  };
};