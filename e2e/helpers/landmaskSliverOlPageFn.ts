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

  const mapLayers = (map: E2eForecastMap) => map.getLayers?.()?.getArray?.() ?? [];
  const layerFeatures = (layer: NonNullable<ReturnType<typeof mapLayers>[number]>) =>
    (layer.getSource?.()?.getFeatures?.() ?? []) as OlFeature[];
  const targetFeatureId = (feature: OlFeature) =>
    feature.getId?.() ?? feature.get?.('featureId') ?? feature.get?.('id');
  const isTargetFeature = (feature: OlFeature): boolean => {
    const id = targetFeatureId(feature);
    if (feature.get?.('outlookType') !== 'tornado') return false;
    if (feature.get?.('probability') !== args.probability) return false;
    if (typeof id !== 'string') return false;
    return id === args.featureId;
  };
  const featureOuterRings = (feature: OlFeature) => outerRings(feature.getGeometry?.());
  const chooseFeatureRing = (feature: OlFeature) => {
    const rings = featureOuterRings(feature);
    return { ring: pickLargestOuterRing(rings), invalidRing: rings.length > 0 };
  };
  const findRingInLayer = (
    layer: NonNullable<ReturnType<typeof mapLayers>[number]>,
  ): { ring?: number[][]; invalidRing: boolean } => {
    let invalidRing = false;
    for (const feature of layerFeatures(layer)) {
      if (!isTargetFeature(feature)) continue;
      const result = chooseFeatureRing(feature);
      if (result.ring) return result;
      invalidRing = invalidRing || result.invalidRing;
    }
    return { invalidRing };
  };
  const findTargetRing = (map: E2eForecastMap): { ring?: number[][]; invalidRing: boolean } => {
    let invalidRing = false;
    for (const layer of mapLayers(map)) {
      const result = findRingInLayer(layer);
      if (result.ring) return result;
      invalidRing = invalidRing || result.invalidRing;
    }
    return { invalidRing };
  };

  const vertexIndexError = (ring: number[][], index: number): string | null =>
    index < 0 || ring.length <= index ? 'vertex-index-out-of-range' : null;
  const vertexAt = (ring: number[][], index: number): [number, number] | null => finitePair(ring[index]);
  const validatedPixel = (pixel: number[] | undefined): { pixel: number[] } | { error: string } => {
    if (!pixel || pixel.length < 2) return { error: 'pixel-from-coordinate-failed' };
    if (!Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) return { error: 'pixel-non-finite' };
    return { pixel };
  };
  const pixelForVertex = (map: E2eForecastMap, vertex: [number, number]) =>
    map.getPixelFromCoordinate?.(vertex);
  const targetRect = (map: E2eForecastMap) => map.getTargetElement?.()?.getBoundingClientRect();
  const screenPoint = (left: number, top: number, pixel: number[]) => ({
    x: left + pixel[0],
    y: top + pixel[1],
  });
  const pointIsInside = (point: { x: number; y: number }, rect: DOMRect): boolean => {
    if (point.x < rect.left || point.y < rect.top) return false;
    return point.x <= rect.right && point.y <= rect.bottom;
  };
  const dragPointsAreInside = (points: LandmaskSliverVertexDragPoints, rect: DOMRect): boolean =>
    pointIsInside(points.start, rect) && pointIsInside(points.end, rect);
  const createDragPoints = (pixel: number[], rect: DOMRect): LandmaskSliverVertexDragPoints => {
    const start = screenPoint(rect.left, rect.top, pixel);
    const end = { x: start.x + (args.pixelDx as number), y: start.y + (args.pixelDy as number) };
    return { start, end };
  };
  const getDragPoints = (
    map: E2eForecastMap,
    ring: number[][],
    setDragError: (message: string) => void,
  ): LandmaskSliverVertexDragPoints | null => {
    const indexError = vertexIndexError(ring, args.vertexIndex as number);
    if (indexError) {
      setDragError(indexError);
      return null;
    }
    const vertex = vertexAt(ring, args.vertexIndex as number);
    if (!vertex) {
      setDragError('vertex-missing-or-non-finite');
      return null;
    }
    const pixelResult = validatedPixel(pixelForVertex(map, vertex));
    if ('error' in pixelResult) {
      setDragError(pixelResult.error);
      return null;
    }
    const rect = targetRect(map);
    if (!rect) {
      setDragError('map-target-element-missing');
      return null;
    }
    const points = createDragPoints(pixelResult.pixel, rect);
    if (!dragPointsAreInside(points, rect)) {
      setDragError('drag-points-out-of-map');
      return null;
    }
    return points;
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

  const { ring, invalidRing } = findTargetRing(map);
  if (!ring?.length) {
    setDragError(invalidRing ? 'tornado-feature-ring-degenerate' : 'tornado-feature-ring-not-found');
    return null;
  }

  if (!wantsDragPoints) {
    return ring;
  }

  const dragPoints = getDragPoints(map, ring, setDragError);
  if (!dragPoints) return null;
  delete dragErrorWindow.__gfcE2eLastDragError;
  return dragPoints;
}
