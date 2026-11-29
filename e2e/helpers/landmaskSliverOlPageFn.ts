export type LandmaskSliverVertexDragPoints = {
  start: { x: number; y: number };
  end: { x: number; y: number };
};

export type LandmaskSliverOlMatchArgs = {
  probability: string;
  featureId: string;
};

export type LandmaskSliverOlDragArgs = LandmaskSliverOlMatchArgs & {
  vertexIndex: number;
  pixelDx: number;
  pixelDy: number;
};

/**
 * Self-contained browser function for `page.evaluate` (no module-scope closures).
 */
// @codescene(disable:"Complex Method", disable:"Large Method", disable:"Complex Conditional", disable:"Overall Code Complexity", disable:"Code Duplication")
export function evaluateLandmaskSliverOlRing(args: LandmaskSliverOlMatchArgs): number[][] | null {
  type E2eForecastMap = {
    getLayers: () => {
      getArray: () => Array<{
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

  const pickLargestOuterRing = (rings: number[][][]): number[][] | undefined =>
    rings.reduce<number[][] | undefined>(
      (largest, ring) => (!largest || ring.length > largest.length ? ring : largest),
      undefined,
    );

  const isSeededTornado = (feature: OlFeature): boolean => {
    if (feature.get?.('outlookType') !== 'tornado') return false;
    if (feature.get?.('probability') !== args.probability) return false;
    const id = feature.getId?.() ?? feature.get?.('featureId') ?? feature.get?.('id');
    return id === args.featureId;
  };

  const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap | null }).__gfcE2eFindForecastMap?.();
  if (!map) return null;

  const layers = map.getLayers?.()?.getArray?.() ?? [];
  for (const layer of layers) {
    const features = (layer.getSource?.()?.getFeatures?.() ?? []) as OlFeature[];
    for (const feature of features) {
      if (!isSeededTornado(feature)) continue;
      const ring = pickLargestOuterRing(outerRings(feature.getGeometry?.()));
      if (ring?.length) return ring;
    }
  }
  return null;
}

/**
 * Self-contained browser function for `page.evaluate` (no module-scope closures).
 */
// @codescene(disable:"Complex Method", disable:"Large Method", disable:"Complex Conditional", disable:"Overall Code Complexity", disable:"Code Duplication")
export function evaluateLandmaskSliverOlDragPoints(
  args: LandmaskSliverOlDragArgs,
): LandmaskSliverVertexDragPoints | null {
  type E2eForecastMap = {
    getPixelFromCoordinate: (coordinate: number[]) => number[] | undefined;
    getTargetElement: () => HTMLElement;
    getLayers: () => {
      getArray: () => Array<{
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

  const pickLargestOuterRing = (rings: number[][][]): number[][] | undefined =>
    rings.reduce<number[][] | undefined>(
      (largest, ring) => (!largest || ring.length > largest.length ? ring : largest),
      undefined,
    );

  const isSeededTornado = (feature: OlFeature): boolean => {
    if (feature.get?.('outlookType') !== 'tornado') return false;
    if (feature.get?.('probability') !== args.probability) return false;
    const id = feature.getId?.() ?? feature.get?.('featureId') ?? feature.get?.('id');
    return id === args.featureId;
  };

  const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap | null }).__gfcE2eFindForecastMap?.();
  if (!map) return null;

  let ring: number[][] | undefined;
  const layers = map.getLayers?.()?.getArray?.() ?? [];
  for (const layer of layers) {
    const features = (layer.getSource?.()?.getFeatures?.() ?? []) as OlFeature[];
    for (const feature of features) {
      if (!isSeededTornado(feature)) continue;
      ring = pickLargestOuterRing(outerRings(feature.getGeometry?.()));
      if (ring?.length) break;
    }
    if (ring?.length) break;
  }
  if (!ring?.length) return null;

  const { vertexIndex, pixelDx, pixelDy } = args;
  if (vertexIndex < 0 || ring.length <= vertexIndex) return null;

  const vertex = ring[vertexIndex];
  if (!vertex || vertex.length < 2) return null;
  if (!Number.isFinite(vertex[0]) || !Number.isFinite(vertex[1])) return null;

  const pixel = map.getPixelFromCoordinate([vertex[0], vertex[1]]);
  if (!pixel || pixel.length < 2) return null;
  if (!Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) return null;

  const target = map.getTargetElement?.();
  if (!target) return null;
  const rect = target.getBoundingClientRect();
  const startPoint = { x: rect.left + pixel[0], y: rect.top + pixel[1] };
  const endPoint = { x: startPoint.x + pixelDx, y: startPoint.y + pixelDy };
  if (
    endPoint.x < 0
    || endPoint.y < 0
    || endPoint.x > window.innerWidth
    || endPoint.y > window.innerHeight
  ) {
    return null;
  }
  return { start: startPoint, end: endPoint };
}