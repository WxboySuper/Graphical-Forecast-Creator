import {
  isLandmaskSliverOpenLayersOuterRingCandidate,
  isLandmaskSliverOuterRingCandidate,
} from './landmaskSliverRingCandidate';
import { safeRingSignedArea } from './landmaskSliverRingArea';

const ringsFromPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates)) return [];
  return coordinates.filter(Array.isArray) as number[][][];
};

const ringsFromMultiPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates)) return [];
  return coordinates.flatMap(ringsFromPolygonCoords);
};

const isFinitePosition = (value: unknown): value is number[] =>
  Array.isArray(value)
  && value.length >= 2
  && Number.isFinite(value[0])
  && Number.isFinite(value[1]);

const outerRingsFromPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates) || !Array.isArray(coordinates[0])) return [];
  const outerRing = coordinates[0];
  if (!outerRing.every(isFinitePosition)) return [];
  return [outerRing as number[][]];
};

const outerRingsFromMultiPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates)) return [];
  return coordinates.flatMap(outerRingsFromPolygonCoords);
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

const pickLargestCandidate = (
  rings: number[][][],
  isCandidate: (ring: number[][]) => boolean,
): number[][] | null => {
  const candidates = rings.filter(isCandidate);
  const firstCandidate = candidates.at(0);
  if (!firstCandidate) return null;
  let largest = firstCandidate;
  let largestArea = Math.abs(safeRingSignedArea(largest));
  if (!Number.isFinite(largestArea)) return null;
  for (const ring of candidates.slice(1)) {
    const area = Math.abs(safeRingSignedArea(ring));
    if (!Number.isFinite(area)) continue;
    if (area > largestArea) {
      largest = ring;
      largestArea = area;
    }
  }
  return largest;
};

/** Matches production clip semantics for stored outlook rings. */
export const pickLargestRing = (rings: number[][][]): number[][] | null =>
  pickLargestCandidate(rings, isLandmaskSliverOuterRingCandidate);

/** Matches the EPSG:3857 ring predicate used by the browser OpenLayers reader. */
export const pickLargestOpenLayersRing = (rings: number[][][]): number[][] | null =>
  pickLargestCandidate(rings, isLandmaskSliverOpenLayersOuterRingCandidate);

export const pickLargestOuterRingFromOutlookGeometry = (
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
): number[][] | null => pickLargestRing(extractOuterRingsFromOutlookGeometry(geometry));
