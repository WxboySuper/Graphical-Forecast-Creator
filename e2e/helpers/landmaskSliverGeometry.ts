import type { Polygon } from 'geojson';
import { geometryHasOnlyValidRings } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';

export const RING_MIN_POSITIONS = 4;

const ringHasMinStructure = (ring: unknown): ring is number[][] => {
  if (!Array.isArray(ring) || ring.length < RING_MIN_POSITIONS) return false;
  if (!ring.every((position) => Array.isArray(position) && position.length >= 2)) return false;
  try {
    return geometryHasOnlyValidRings({ type: 'Polygon', coordinates: [ring] } as Polygon);
  } catch {
    return false;
  }
};

const ringsFromPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates)) return [];
  return coordinates.filter(ringHasMinStructure);
};

const ringsFromMultiPolygonCoords = (coordinates: unknown): number[][][] => {
  if (!Array.isArray(coordinates)) return [];
  return coordinates.flatMap((polygon) => ringsFromPolygonCoords(polygon));
};

export const extractRingsFromOutlookGeometry = (
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
): number[][][] => {
  if (!geometry?.type || !geometry.coordinates) return [];
  if (geometry.type === 'Polygon') return ringsFromPolygonCoords(geometry.coordinates);
  if (geometry.type === 'MultiPolygon') return ringsFromMultiPolygonCoords(geometry.coordinates);
  return [];
};