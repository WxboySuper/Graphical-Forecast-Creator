import {
  MIN_RING_POSITIONS,
  RING_COORDINATE_EPSILON,
  ringHasMinDistinctVertices,
  ringHasMinDistinctVerticesWithEpsilon,
} from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';

/** Passed into Playwright `page.evaluate` so browser ring rules stay aligned with Node. */
export const LANDMASK_SLIVER_E2E_RING_MIN = MIN_RING_POSITIONS;
/** First/last position gap tolerance for EPSG:3857 OpenLayers rings (meters). */
export const LANDMASK_SLIVER_E2E_OL_CLOSURE_EPS = 1e-6;
/** Distinct-vertex bucket size for EPSG:3857 OpenLayers rings (meters); not degree-scale RING_COORDINATE_EPSILON. */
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

export const ringIsClosedWithinEpsilon = (ring: number[][]): boolean =>
  ringIsClosedWithinCoordinateEpsilon(ring, RING_COORDINATE_EPSILON);

/** Matches production clip semantics for outer-ring selection in land-mask sliver e2e. */
export const isLandmaskSliverOuterRingCandidate = (ring: number[][]): boolean =>
  ring.length >= MIN_RING_POSITIONS
  && ring.every(isFiniteCoord)
  && ringIsClosedWithinEpsilon(ring)
  && ringHasMinDistinctVertices(ring);

/** Validates outer rings read from OpenLayers in EPSG:3857 (meters). */
export const isLandmaskSliverOpenLayersOuterRingCandidate = (ring: number[][]): boolean =>
  ring.length >= MIN_RING_POSITIONS
  && ring.every(isFiniteCoord)
  && ringIsClosedWithinCoordinateEpsilon(ring, LANDMASK_SLIVER_E2E_OL_CLOSURE_EPS)
  && ringHasMinDistinctVerticesWithEpsilon(ring, LANDMASK_SLIVER_E2E_OL_DISTINCT_VERTEX_EPS);