import type { MultiPolygon, Polygon, Position } from 'geojson';

export const MIN_RING_POSITIONS = 4;
export const RING_COORDINATE_EPSILON = 1e-9;

const isFiniteLonLat = (position: Position): boolean =>
  Array.isArray(position)
  && position.length >= 2
  && typeof position[0] === 'number'
  && typeof position[1] === 'number'
  && Number.isFinite(position[0])
  && Number.isFinite(position[1]);

const ringIsClosedWithinEpsilon = (ring: Position[]): boolean => {
  const [firstLon, firstLat] = ring[0];
  const [lastLon, lastLat] = ring[ring.length - 1];
  return Math.abs(firstLon - lastLon) <= RING_COORDINATE_EPSILON
    && Math.abs(firstLat - lastLat) <= RING_COORDINATE_EPSILON;
};

export const ringHasMinDistinctVerticesWithEpsilon = (ring: Position[], epsilon: number): boolean => {
  const keys = new Set<string>();
  for (const [lon, lat] of ring) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
    keys.add(`${Math.round(lon / epsilon)}:${Math.round(lat / epsilon)}`);
  }
  return keys.size >= 3;
};

export const ringHasMinDistinctVertices = (ring: Position[]): boolean =>
  ringHasMinDistinctVerticesWithEpsilon(ring, RING_COORDINATE_EPSILON);

const isValidRing = (ring: Position[]): boolean => {
  if (ring.length < MIN_RING_POSITIONS) return false;
  if (!ring.every(isFiniteLonLat)) return false;
  if (!ringIsClosedWithinEpsilon(ring)) return false;
  return ringHasMinDistinctVertices(ring);
};

/** Drops hole rings with too few positions; returns null when the outer ring is degenerate. */
const sanitizePolygonRings = (rings: Position[][]): Position[][] | null => {
  if (rings.length === 0 || !isValidRing(rings[0])) {
    return null;
  }
  const outer = rings[0];
  const holes = rings.slice(1).filter(isValidRing);
  return [outer, ...holes];
};

/**
 * Removes degenerate rings from a clipped polygon before Turf validators run.
 * MultiPolygon pieces with invalid outer rings are dropped entirely.
 */
export const dropDegenerateClipRings = (
  geometry: Polygon | MultiPolygon,
): Polygon | MultiPolygon | null => {
  if (geometry.type === 'Polygon') {
    const coordinates = sanitizePolygonRings(geometry.coordinates);
    return coordinates ? { type: 'Polygon', coordinates } : null;
  }

  const polygons = geometry.coordinates
    .map(sanitizePolygonRings)
    .filter((coordinates): coordinates is Position[][] => coordinates !== null);

  if (polygons.length === 0) {
    return null;
  }
  if (polygons.length === 1) {
    return { type: 'Polygon', coordinates: polygons[0] };
  }
  return { type: 'MultiPolygon', coordinates: polygons };
};

/** True when every ring in the geometry has at least four positions. */
export const geometryHasOnlyValidRings = (geometry: Polygon | MultiPolygon): boolean => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.every((rings) => rings.every(isValidRing));
};