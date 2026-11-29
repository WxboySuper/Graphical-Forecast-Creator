import { featureCollection, intersect } from '@turf/turf';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import type { LandMaskFeature } from '../types';

type OutlookFeature = Feature<Polygon | MultiPolygon>;

/**
 * Coastal sliver ring class recorded for GFC-WEB-1C (invalid for `cleanCoords` after land-mask clip).
 * Anchored near Boston Harbor in the same neighborhood as Sentry user geo.
 */
/** 4 positions with only two distinct vertices — `cleanCoords` rejects with GFC-WEB-1C message. */
const GFC_WEB_1C_COASTAL_SLIVER_RING: Position[] = [
  [-70.912, 42.351],
  [-70.911, 42.351],
  [-70.912, 42.351],
  [-70.912, 42.351],
];

const polygonCoordsFromFeature = (geometry: Polygon | MultiPolygon): Position[][][] => {
  if (geometry.type === 'Polygon') {
    return [geometry.coordinates];
  }
  return geometry.coordinates;
};

/**
 * Builds the land-mask intersect shape tied to GFC-WEB-1C: a real `turf.intersect` against the vendored
 * mask, plus an extra coastal MultiPolygon piece that matches the degenerate sliver rings seen after
 * `modify-outlook` trimming. No `jest` mocks — intersect runs once on the caller's outlook.
 */
export const buildGfcWeb1cCoastalClipIntersect = (
  outlook: OutlookFeature,
  landMask: LandMaskFeature,
): Feature<Polygon | MultiPolygon> => {
  const primary = intersect(featureCollection([outlook, landMask]));
  if (!primary) {
    throw new Error('Expected primary land-mask intersect for GFC-WEB-1C fixture');
  }

  const primaryPieces = polygonCoordsFromFeature(primary.geometry);
  const geometry: MultiPolygon = {
    type: 'MultiPolygon',
    coordinates: [
      ...primaryPieces,
      [GFC_WEB_1C_COASTAL_SLIVER_RING],
    ],
  };

  return {
    type: 'Feature',
    properties: {},
    geometry,
  };
};