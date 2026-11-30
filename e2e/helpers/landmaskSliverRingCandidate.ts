import {
  MIN_RING_POSITIONS,
  RING_COORDINATE_EPSILON,
  ringHasMinDistinctVerticesWithEpsilon,
} from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';

/**
 * Numeric thresholds passed into Playwright `page.evaluate` so browser ring rules
 * stay aligned with Node. The predicate functions themselves are not serializable.
 */
export const LANDMASK_SLIVER_E2E_RING_MIN = MIN_RING_POSITIONS;
/**
 * OpenLayers uses EPSG:3857 meters while clip rings use longitude/latitude degrees.
 * The 1 µm closure tolerance absorbs projection round-trip noise; the 1 mm bucket
 * avoids treating sub-millimeter duplicate vertices as distinct in map coordinates.
 */
export const LANDMASK_SLIVER_E2E_OL_CLOSURE_EPS = 1e-6;
export const LANDMASK_SLIVER_E2E_OL_DISTINCT_VERTEX_EPS = 1e-3;
const isFiniteCoord = (pt: unknown): pt is [number, number] =>
  Array.isArray(pt)
  && pt.length >= 2
  && Number.isFinite(pt[0])
  && Number.isFinite(pt[1]);

export const ringIsClosedWithinCoordinateEpsilon = (ring: number[][], epsilon: number): boolean => {
  if (ring.length < MIN_RING_POSITIONS) return false;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (!isFiniteCoord(first) || !isFiniteCoord(last)) return false;
  const [fx, fy] = first;
  const [lx, ly] = last;
  return Math.abs(fx - lx) <= epsilon && Math.abs(fy - ly) <= epsilon;
};

const isOuterRingCandidate = (ring: number[][], closureEpsilon: number, distinctEpsilon: number): boolean =>
  ring.length >= MIN_RING_POSITIONS
  && ring.every(isFiniteCoord)
  && ringIsClosedWithinCoordinateEpsilon(ring, closureEpsilon)
  && ringHasMinDistinctVerticesWithEpsilon(ring, distinctEpsilon);

/** Matches production clip semantics for outer-ring selection in land-mask sliver e2e. */
export const isLandmaskSliverOuterRingCandidate = (ring: number[][]): boolean =>
  isOuterRingCandidate(ring, RING_COORDINATE_EPSILON, RING_COORDINATE_EPSILON);

/** Validates outer rings read from OpenLayers in EPSG:3857 (meters). */
export const isLandmaskSliverOpenLayersOuterRingCandidate = (ring: number[][]): boolean =>
  isOuterRingCandidate(ring, LANDMASK_SLIVER_E2E_OL_CLOSURE_EPS, LANDMASK_SLIVER_E2E_OL_DISTINCT_VERTEX_EPS);
