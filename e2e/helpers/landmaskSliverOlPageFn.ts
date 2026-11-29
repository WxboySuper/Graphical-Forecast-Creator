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
};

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

/**
 * Single browser-side implementation for seeded tornado ring reads (used via `page.evaluate`).
 */
// @codescene(disable:"Complex Method", disable:"Large Method", disable:"Complex Conditional")
export function evaluateLandmaskSliverOlRead(
  args: LandmaskSliverOlPageArgs,
): number[][] | LandmaskSliverVertexDragPoints | null {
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
  for (const layer of map.getLayers().getArray()) {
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
  if (vertexIndex === undefined || pixelDx === undefined || pixelDy === undefined) {
    return ring;
  }

  if (vertexIndex < 0 || ring.length <= vertexIndex) return null;

  const vertex = ring[vertexIndex];
  if (!vertex || vertex.length < 2) return null;
  if (!Number.isFinite(vertex[0]) || !Number.isFinite(vertex[1])) return null;

  const pixel = map.getPixelFromCoordinate([vertex[0], vertex[1]]);
  if (!pixel || pixel.length < 2) return null;
  if (!Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) return null;

  const rect = map.getTargetElement().getBoundingClientRect();
  const startPoint = { x: rect.left + pixel[0], y: rect.top + pixel[1] };
  return { start: startPoint, end: { x: startPoint.x + pixelDx, y: startPoint.y + pixelDy } };
}