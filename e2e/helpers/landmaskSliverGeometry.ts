import { MIN_RING_POSITIONS } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';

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

const ringSignedArea = (ring: number[][]): number => {
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
};

/** Matches OpenLayers helper: drag/read the piece with the largest outer ring after land-mask trim. */
export const pickLargestRing = (rings: number[][][]): number[][] | null => {
  if (rings.length === 0) return null;
  return rings.reduce<number[][]>(
    (largest, ring) => (Math.abs(ringSignedArea(ring)) > Math.abs(ringSignedArea(largest)) ? ring : largest),
    rings[0],
  );
};

export const pickLargestOuterRingFromOutlookGeometry = (
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
): number[][] | null => pickLargestRing(extractOuterRingsFromOutlookGeometry(geometry));
