import type { MultiPolygon, Polygon, Position } from 'geojson';

const MIN_RING_POSITIONS = 4;

const isValidRing = (ring: Position[]): boolean => {
  if (ring.length < MIN_RING_POSITIONS) return false;
  const [firstLon, firstLat] = ring[0];
  const [lastLon, lastLat] = ring[ring.length - 1];
  const epsilon = 1e-9;
  if (Math.abs(firstLon - lastLon) > epsilon || Math.abs(firstLat - lastLat) > epsilon) return false;
  return new Set(ring.map(([lon, lat]) => `${lon},${lat}`)).size >= 3;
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