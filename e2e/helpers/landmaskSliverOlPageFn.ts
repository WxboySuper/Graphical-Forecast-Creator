export type LandmaskSliverVertexDragPoints = {
  start: { x: number; y: number };
  end: { x: number; y: number };
};

export type LandmaskSliverOlPageArgs = {
  probability: string;
  featureId: string;
  vertexIndex?: number;
  pixelDx?: number;
  pixelDy?: number;
  ringMinPositions: number;
  /** EPSG:3857 ring closure tolerance in meters. */
  ringClosureEpsilonMeters: number;
  /** EPSG:3857 distinct-vertex bucket size in meters. */
  ringDistinctVertexEpsilonMeters: number;
  /** Optional fixtures used to compare browser ring selection against the Node predicate. */
  candidateRings?: number[][][];
};

/**
 * Self-contained browser function for `page.evaluate` (no module-scope closures).
 * Returns an outer ring when drag args are omitted; otherwise returns viewport drag points.
 */
// @codescene(disable:"Complex Method", disable:"Large Method", disable:"Complex Conditional", disable:"Overall Code Complexity")
export function evaluateLandmaskSliverOl(
  args: LandmaskSliverOlPageArgs,
): number[][] | LandmaskSliverVertexDragPoints | null {
  // Keep in sync with e2e/helpers/e2eForecastMap.ts (browser evaluate cannot import that module).
  type E2eForecastMap = {
    getPixelFromCoordinate?: (coordinate: number[]) => number[] | undefined;
    getTargetElement?: () => HTMLElement;
    getLayers?: () => {
      getArray?: () => Array<{
        getSource?: () => {
          getFeatures?: () => Array<{
            get?: (key: string) => unknown;
            getId?: () => unknown;
            getGeometry?: () => {
              getType?: () => string;
              getCoordinates?: () => number[][][] | number[][][][];
            } | undefined;
          }>;
        } | undefined;
      }>;
    };
  };
  type OlGeometry = {
    getType?: () => string;
    getCoordinates?: () => number[][][] | number[][][][];
  };
  type OlFeature = {
    get?: (key: string) => unknown;
    getId?: () => unknown;
    getGeometry?: () => OlGeometry | undefined;
  };

  const polygonOuterRings = (coordinates: number[][][]): number[][][] => {
    const outer = coordinates[0];
    return outer ? [outer] : [];
  };

  const multiPolygonOuterRings = (coordinates: number[][][][]): number[][][] =>
    coordinates
      .map((polygon) => polygon[0])
      .filter((ring): ring is number[][] => Boolean(ring?.length));

  const outerRings = (geometry: OlGeometry | undefined): number[][][] => {
    const geomType = geometry?.getType?.();
    const coordinates = geometry?.getCoordinates?.();
    if (!coordinates) return [];
    if (geomType === 'Polygon') return polygonOuterRings(coordinates as number[][][]);
    if (geomType === 'MultiPolygon') return multiPolygonOuterRings(coordinates as number[][][][]);
    return [];
  };

  const finitePair = (value: unknown): [number, number] | null => {
    if (!Array.isArray(value) || value.length < 2) return null;
    const [x, y] = value;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return [x, y];
  };
  const ringSignedArea = (ring: number[][]): number => {
    if (!Array.isArray(ring) || ring.length === 0) return Number.NaN;
    let area = 0;
    for (let i = 0; i < ring.length; i += 1) {
      const p1 = finitePair(ring[i]);
      const p2 = finitePair(ring[(i + 1) % ring.length]);
      if (!p1 || !p2) return Number.NaN;
      area += p1[0] * p2[1] - p2[0] * p1[1];
    }
    return area / 2;
  };

  // Keep in sync with dropDegenerateClipRings (MIN_RING_POSITIONS, RING_COORDINATE_EPSILON, ringHasMinDistinctVertices).
  const RING_MIN = args.ringMinPositions;
  const CLOSURE_EPS_M = args.ringClosureEpsilonMeters;
  const DISTINCT_VERTEX_EPS_M = args.ringDistinctVertexEpsilonMeters;
  const finiteRingPt = (pt: unknown): boolean =>
    Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]);
  const ringClosed = (ring: number[][]): boolean => {
    if (!Array.isArray(ring) || ring.length === 0) return false;
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (!finiteRingPt(first) || !finiteRingPt(last)) return false;
    const [fx, fy] = first;
    const [lx, ly] = last;
    return Math.abs(fx - lx) <= CLOSURE_EPS_M && Math.abs(fy - ly) <= CLOSURE_EPS_M;
  };
  const hasMinDistinctVertices = (ring: number[][]): boolean => {
    const keys = new Set<string>();
    for (const pt of ring) {
      if (!finiteRingPt(pt)) return false;
      keys.add(`${Math.round(pt[0] / DISTINCT_VERTEX_EPS_M)}:${Math.round(pt[1] / DISTINCT_VERTEX_EPS_M)}`);
    }
    return keys.size >= 3;
  };
  // Keep in sync with isLandmaskSliverOpenLayersOuterRingCandidate (Node).
  const isOuterRingCandidate = (ring: number[][]): boolean =>
    Array.isArray(ring)
    && ring.length >= RING_MIN
    && ring.every(finiteRingPt)
    && ringClosed(ring)
    && hasMinDistinctVertices(ring);

  const pickLargestOuterRing = (rings: number[][][]): number[][] | undefined => {
    const candidates = rings.filter(isOuterRingCandidate);
    if (candidates.length === 0) return undefined;
    const [largest, ...rest] = candidates;
    if (!largest) return undefined;
    let best = largest;
    let largestArea = Math.abs(ringSignedArea(best));
    if (!Number.isFinite(largestArea)) return undefined;
    for (const ring of rest) {
      const area = Math.abs(ringSignedArea(ring));
      if (!Number.isFinite(area)) continue;
      if (area > largestArea) {
        best = ring;
        largestArea = area;
      }
    }
    return best;
  };

  if (args.candidateRings) {
    return pickLargestOuterRing(args.candidateRings) ?? null;
  }

  const dragErrorWindow = window as Window & {
    __gfcE2eLastDragError?: string;
    __gfcE2eLastOlReadError?: string;
  };
  const wantsDragPoints =
    args.vertexIndex !== undefined && args.pixelDx !== undefined && args.pixelDy !== undefined;
  delete dragErrorWindow.__gfcE2eLastOlReadError;
  delete dragErrorWindow.__gfcE2eLastDragError;
  const setDragError = (message: string) => {
    dragErrorWindow.__gfcE2eLastOlReadError = message;
    if (wantsDragPoints) dragErrorWindow.__gfcE2eLastDragError = message;
  };

  const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap | null }).__gfcE2eFindForecastMap?.();
  if (!map) {
    setDragError('forecast-map-not-ready');
    return null;
  }

  let ring: number[][] | undefined;
  let matchingFeatureHadInvalidRing = false;
  const layers = map.getLayers?.()?.getArray?.() ?? [];
  for (const layer of layers) {
    const features = (layer.getSource?.()?.getFeatures?.() ?? []) as OlFeature[];
    for (const feature of features) {
      if (feature.get?.('outlookType') !== 'tornado') continue;
      if (feature.get?.('probability') !== args.probability) continue;
      const featureId = feature.getId?.() ?? feature.get?.('featureId') ?? feature.get?.('id');
      if (typeof featureId !== 'string' || featureId !== args.featureId) continue;
      const candidates = outerRings(feature.getGeometry?.());
      ring = pickLargestOuterRing(candidates);
      if (!ring && candidates.length > 0) matchingFeatureHadInvalidRing = true;
      if (ring?.length) break;
    }
    if (ring?.length) break;
  }
  if (!ring?.length) {
    setDragError(matchingFeatureHadInvalidRing ? 'tornado-feature-ring-degenerate' : 'tornado-feature-ring-not-found');
    return null;
  }

  if (!wantsDragPoints) {
    return ring;
  }

  const vertexIndex = args.vertexIndex as number;
  const pixelDx = args.pixelDx as number;
  const pixelDy = args.pixelDy as number;

  if (vertexIndex < 0 || ring.length <= vertexIndex) {
    setDragError('vertex-index-out-of-range');
    return null;
  }

  const vertex = ring[vertexIndex];
  if (!vertex || vertex.length < 2) {
    setDragError('vertex-missing-or-short');
    return null;
  }
  if (!Number.isFinite(vertex[0]) || !Number.isFinite(vertex[1])) {
    setDragError('vertex-non-finite');
    return null;
  }

  const pixel = map.getPixelFromCoordinate?.([vertex[0], vertex[1]]);
  if (!pixel || pixel.length < 2) {
    setDragError('pixel-from-coordinate-failed');
    return null;
  }
  if (!Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) {
    setDragError('pixel-non-finite');
    return null;
  }

  const target = map.getTargetElement?.();
  if (!target) {
    setDragError('map-target-element-missing');
    return null;
  }
  const rect = target.getBoundingClientRect();
  const startPoint = { x: rect.left + pixel[0], y: rect.top + pixel[1] };
  const endPoint = { x: startPoint.x + pixelDx, y: startPoint.y + pixelDy };
  const inMapRect = (point: { x: number; y: number }) =>
    point.x >= rect.left
    && point.y >= rect.top
    && point.x <= rect.right
    && point.y <= rect.bottom;

  if (!inMapRect(startPoint) || !inMapRect(endPoint)) {
    setDragError('drag-points-out-of-map');
    return null;
  }
  delete dragErrorWindow.__gfcE2eLastDragError;
  return { start: startPoint, end: endPoint };
}
