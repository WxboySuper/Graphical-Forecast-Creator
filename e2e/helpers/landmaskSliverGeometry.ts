import { MIN_RING_POSITIONS } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';
import { isLandmaskSliverOuterRingCandidate } from './landmaskSliverRingCandidate';
import { safeRingSignedArea } from './landmaskSliverRingArea';

export const RING_MIN_POSITIONS = MIN_RING_POSITIONS;

const ringsFromPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates)) return [];
  return coordinates.filter(Array.isArray) as number[][][];
};

const ringsFromMultiPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates)) return [];
  return coordinates.flatMap(ringsFromPolygonCoords);
};

const outerRingsFromPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates) || !Array.isArray(coordinates[0])) return [];
  return [coordinates[0] as number[][]];
};

const outerRingsFromMultiPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates)) return [];
  return coordinates
    .map((polygon) => (Array.isArray(polygon) && Array.isArray(polygon[0]) ? (polygon[0] as number[][]) : null))
    .filter((ring): ring is number[][] => ring !== null);
};

/** Outer rings only (excludes polygon holes). */
export const extractOuterRingsFromOutlookGeometry = (
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
): number[][][] => {
  if (!geometry?.type || !geometry.coordinates) return [];
  if (geometry.type === 'Polygon') return outerRingsFromPolygonCoords(geometry.coordinates);
  if (geometry.type === 'MultiPolygon') return outerRingsFromMultiPolygonCoords(geometry.coordinates);
  return [];
};

/**
 * Returns every stored ring without filtering. Callers validate the complete geometry separately.
 */
export const extractRingsFromOutlookGeometry = (
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
): number[][][] => {
  if (!geometry?.type || !geometry.coordinates) return [];
  if (geometry.type === 'Polygon') return ringsFromPolygonCoords(geometry.coordinates);
  if (geometry.type === 'MultiPolygon') return ringsFromMultiPolygonCoords(geometry.coordinates);
  return [];
};

/** Matches OpenLayers helper: drag/read the piece with the largest outer ring after land-mask trim. */
export const pickLargestRing = (rings: number[][][]): number[][] | null => {
  const candidates = rings.filter(isLandmaskSliverOuterRingCandidate);
  if (candidates.length === 0) return null;
  const firstCandidate = candidates[0];
  if (!firstCandidate) return null;
  let largest = firstCandidate;
  let largestArea = Math.abs(safeRingSignedArea(largest));
  for (const ring of candidates.slice(1)) {
    const area = Math.abs(safeRingSignedArea(ring));
    if (area > largestArea) {
      largest = ring;
      largestArea = area;
    }
  }
  return largest;
};

export const pickLargestOuterRingFromOutlookGeometry = (
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
): number[][] | null => pickLargestRing(extractOuterRingsFromOutlookGeometry(geometry));
