const finiteCoordPair = (value: unknown): [number, number] | null => {
  if (!Array.isArray(value) || value.length < 2) return null;
  const [x, y] = value;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [x, y];
};

/**
 * Shoelace signed area. Invalid positions return NaN, so callers must skip the
 * ring when ranking by area instead of treating its valid subset as complete.
 */
export const safeRingSignedArea = (ring: number[][]): number => {
  if (!Array.isArray(ring) || ring.length === 0) return Number.NaN;
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const p1 = finiteCoordPair(ring[i]);
    const p2 = finiteCoordPair(ring[(i + 1) % ring.length]);
    if (!p1 || !p2) return Number.NaN;
    area += p1[0] * p2[1] - p2[0] * p1[1];
  }
  return area / 2;
};
