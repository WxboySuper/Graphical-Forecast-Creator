const finiteCoordPair = (value: unknown): [number, number] | null => {
  if (!Array.isArray(value) || value.length < 2) return null;
  const [x, y] = value;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [x, y];
};

/** Shoelace signed area; skips malformed positions instead of throwing. */
export const safeRingSignedArea = (ring: number[][]): number => {
  if (!Array.isArray(ring) || ring.length === 0) return 0;
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const p1 = finiteCoordPair(ring[i]);
    const p2 = finiteCoordPair(ring[(i + 1) % ring.length]);
    if (!p1 || !p2) continue;
    area += p1[0] * p2[1] - p2[0] * p1[1];
  }
  return area / 2;
};