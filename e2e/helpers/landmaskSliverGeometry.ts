export const RING_MIN_POSITIONS = 4;

export const extractRingsFromOutlookGeometry = (
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
): number[][][] => {
  if (!geometry?.type || !geometry.coordinates) return [];
  if (geometry.type === 'Polygon') {
    const polygon = geometry.coordinates as number[][][];
    return polygon.filter((ring) => Array.isArray(ring) && ring.length > 0);
  }
  if (geometry.type === 'MultiPolygon') {
    const multi = geometry.coordinates as number[][][][];
    const rings: number[][][] = [];
    for (const polygon of multi) {
      if (!Array.isArray(polygon)) continue;
      const outer = polygon[0];
      if (Array.isArray(outer) && outer.length > 0) rings.push(outer);
    }
    return rings;
  }
  return [];
};

export const ringIsValid = (ring: number[][]): boolean => {
  if (ring.length < RING_MIN_POSITIONS) return false;
  if (!ring.every((position) => position.length >= 2)) return false;
  const [firstLon, firstLat] = ring[0];
  const [lastLon, lastLat] = ring[ring.length - 1];
  const epsilon = 1e-9;
  if (Math.abs(firstLon - lastLon) > epsilon || Math.abs(firstLat - lastLat) > epsilon) return false;
  const distinct = new Set(ring.map(([lon, lat]) => `${lon},${lat}`));
  return distinct.size >= 3;
};

export const allOutlookRingsValid = (rings: number[][][]): boolean =>
  rings.length > 0 && rings.every(ringIsValid);