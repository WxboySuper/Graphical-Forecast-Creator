export const RING_MIN_POSITIONS = 4;

const ringHasMinStructure = (ring: unknown): ring is number[][] => {
  if (!Array.isArray(ring) || ring.length < RING_MIN_POSITIONS) return false;
  return ring.every(
    (position) =>
      Array.isArray(position) &&
      position.length >= 2 &&
      Number.isFinite(position[0]) &&
      Number.isFinite(position[1]),
  );
};

export const extractRingsFromOutlookGeometry = (
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
): number[][][] => {
  if (!geometry?.type || !geometry.coordinates) return [];
  if (geometry.type === 'Polygon') {
    const polygon = geometry.coordinates as number[][][];
    if (!Array.isArray(polygon)) return [];
    return polygon.filter(ringHasMinStructure);
  }
  if (geometry.type === 'MultiPolygon') {
    const multi = geometry.coordinates;
    if (!Array.isArray(multi)) return [];
    const rings: number[][][] = [];
    for (const polygon of multi) {
      if (!Array.isArray(polygon)) continue;
      for (const ring of polygon) {
        if (ringHasMinStructure(ring)) rings.push(ring);
      }
    }
    return rings;
  }
  return [];
};