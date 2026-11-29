export const RING_MIN_POSITIONS = 4;

export const extractRingsFromOutlookGeometry = (
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
): number[][][] => {
  if (!geometry?.type || !geometry.coordinates) return [];
  if (geometry.type === 'Polygon') {
    const polygon = geometry.coordinates as number[][][];
    if (!Array.isArray(polygon)) return [];
    return polygon.filter((ring) => Array.isArray(ring) && ring.length > 0);
  }
  if (geometry.type === 'MultiPolygon') {
    const multi = geometry.coordinates;
    if (!Array.isArray(multi)) return [];
    const rings: number[][][] = [];
    for (const polygon of multi) {
      if (!Array.isArray(polygon)) continue;
      for (const ring of polygon) {
        if (Array.isArray(ring) && ring.length > 0) rings.push(ring);
      }
    }
    return rings;
  }
  return [];
};