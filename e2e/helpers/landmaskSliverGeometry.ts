import { MIN_RING_POSITIONS } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';

export const RING_MIN_POSITIONS = MIN_RING_POSITIONS;

const isPersistedRing = (ring: unknown): ring is number[][] =>
  Array.isArray(ring) && ring.length >= MIN_RING_POSITIONS;

const ringsFromPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates)) return [];
  return coordinates.filter(isPersistedRing);
};

const ringsFromMultiPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates)) return [];
  return coordinates.flatMap(ringsFromPolygonCoords);
};

/**
 * All rings with at least `RING_MIN_POSITIONS` from a persisted Polygon or MultiPolygon.
 * Full geometry validity is asserted separately via `geometryHasOnlyValidRings`.
 */
export const extractRingsFromOutlookGeometry = (
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
): number[][][] => {
  if (!geometry?.type || !geometry.coordinates) return [];
  if (geometry.type === 'Polygon') return ringsFromPolygonCoords(geometry.coordinates);
  if (geometry.type === 'MultiPolygon') return ringsFromMultiPolygonCoords(geometry.coordinates);
  return [];
};