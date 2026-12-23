/**
 * Geometry checks for polygons drawn on the Winter map. Rings are in map
 * (EPSG:3857) units, so the size check needs the current view resolution.
 */

export type Ring = readonly (readonly number[])[];

/** Smallest drawn area that still shows on screen: a 4 x 4 px square. */
export const MIN_DRAWN_AREA_PIXELS = 16;

export const CROSSING_MESSAGE = 'This shape crosses itself. Draw it again without crossing lines.';
export const TOO_SMALL_MESSAGE = 'This area is too small to show on the map. Draw a larger area or zoom in.';
// Vertex-drag refusals: the edit is reverted, so the wording says so.
export const EDIT_CROSSING_MESSAGE = 'That move would make the area cross itself, so the change was undone. Move the point without crossing lines.';
export const EDIT_TOO_SMALL_MESSAGE = 'That move would make the area too small to show on the map, so the change was undone. Keep the area large enough or zoom in.';
export const EDIT_HOLE_MESSAGE = 'That move would push a hole out of the area or into another hole, so the change was undone. Keep holes inside and apart.';

const orientation = (a: readonly number[], b: readonly number[], c: readonly number[]): number => {
  const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (cross > 0) return 1;
  if (cross < 0) return -1;
  return 0;
};

const onSegment = (a: readonly number[], b: readonly number[], p: readonly number[]): boolean => (
  Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0])
  && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1])
);

/** True when segments p1-p2 and q1-q2 share any point, including touching ends. */
const segmentsTouch = (p1: readonly number[], p2: readonly number[], q1: readonly number[], q2: readonly number[]): boolean => {
  const o1 = orientation(p1, p2, q1);
  const o2 = orientation(p1, p2, q2);
  const o3 = orientation(q1, q2, p1);
  const o4 = orientation(q1, q2, p2);
  if (o1 !== o2 && o3 !== o4) return true;
  // A collinear point lying on the other segment also counts as touching.
  return ([
    [o1, p1, p2, q1], [o2, p1, p2, q2], [o3, q1, q2, p1], [o4, q1, q2, p2],
  ] as const).some(([turn, a, b, point]) => turn === 0 && onSegment(a, b, point));
};

/**
 * True when a closed ring crosses or touches itself. Neighbouring edges share a
 * vertex by design and are skipped, including the first and last edge that meet at the closing point.
 */
export const ringSelfIntersects = (ring: Ring): boolean => {
  const edgeCount = ring.length - 1;
  for (let i = 0; i < edgeCount; i += 1) {
    for (let j = i + 2; j < edgeCount; j += 1) {
      if (i === 0 && j === edgeCount - 1) continue;
      if (segmentsTouch(ring[i], ring[i + 1], ring[j], ring[j + 1])) return true;
    }
  }
  return false;
};

/** Shoelace area of a ring, converted from map units to square screen pixels at this resolution. */
export const ringAreaPixels = (ring: Ring, resolution: number): number => {
  let twiceArea = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    twiceArea += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return Math.abs(twiceArea) / 2 / (resolution * resolution);
};

/** Returns the reason to reject a drawn ring, or null when it may be committed. */
export const checkDrawnRing = (ring: Ring, resolution: number): string | null => {
  if (ringSelfIntersects(ring)) return CROSSING_MESSAGE;
  if (ringAreaPixels(ring, resolution) < MIN_DRAWN_AREA_PIXELS) return TOO_SMALL_MESSAGE;
  return null;
};

/** Ray-casting test for a point against a closed ring. */
const pointInRing = (point: readonly number[], ring: Ring): boolean => {
  let inside = false;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [a, b] = [ring[i], ring[i + 1]];
    if ((a[1] > point[1]) === (b[1] > point[1])) continue;
    if (point[0] < a[0] + ((point[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) inside = !inside;
  }
  return inside;
};

const ringsTouch = (first: Ring, second: Ring): boolean => first.slice(1).some((end, i) => (
  second.slice(1).some((otherEnd, j) => segmentsTouch(first[i], end, second[j], otherEnd))
));

/** True when a hole leaves the outer ring, or touches or nests with another hole. */
const holesMisplaced = ([outer, ...holes]: readonly Ring[]): boolean => holes.some((hole, index) => (
  ringsTouch(hole, outer)
  || !pointInRing(hole[0], outer)
  || holes.slice(index + 1).some((other) => (
    ringsTouch(hole, other) || pointInRing(hole[0], other) || pointInRing(other[0], hole)
  ))
));

/**
 * Returns the reason to reject an edited polygon, or null when it may be committed.
 * A vertex drag can change the outer ring or a hole; the size floor applies to the outer ring only.
 */
export const checkEditedRings = (rings: readonly Ring[], resolution: number): string | null => {
  if (rings.some((ring) => ringSelfIntersects(ring))) return EDIT_CROSSING_MESSAGE;
  if (rings.length === 0) return null;
  if (ringAreaPixels(rings[0], resolution) < MIN_DRAWN_AREA_PIXELS) return EDIT_TOO_SMALL_MESSAGE;
  return holesMisplaced(rings) ? EDIT_HOLE_MESSAGE : null;
};
