import type { Page } from '@playwright/test';
import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_PROBABILITY,
} from '../fixtures/landmaskSliverOutlook';
import type { E2eForecastMap } from './e2eForecastMap';

/**
 * Reads the seeded tornado outer ring from OpenLayers (EPSG:3857).
 * The fixture seeds one tornado polygon; when trim yields MultiPolygon we target the first piece's outer ring.
 */
// @codescene(disable:"Complex Method")
export const readTornadoRingFromOpenLayers = async (page: Page): Promise<number[][] | null> =>
  page.evaluate(
    ({ probability, featureId }) => {
      type OlGeometry = {
        getType?: () => string;
        getCoordinates?: () => number[][][] | number[][][][];
      };
      type OlFeature = {
        get?: (key: string) => unknown;
        getId?: () => unknown;
        getGeometry?: () => OlGeometry | undefined;
      };

      const outerRings = (geometry: OlGeometry | undefined): number[][][] => {
        const geomType = geometry?.getType?.();
        const coordinates = geometry?.getCoordinates?.();
        if (!coordinates) return [];
        if (geomType === 'Polygon') {
          const outer = (coordinates as number[][][])[0];
          return outer ? [outer] : [];
        }
        if (geomType === 'MultiPolygon') {
          return (coordinates as number[][][][])
            .map((polygon) => polygon[0])
            .filter((ring): ring is number[][] => Boolean(ring?.length));
        }
        return [];
      };

      const pickLargestOuterRing = (rings: number[][][]): number[][] | undefined =>
        rings.reduce<number[][] | undefined>(
          (largest, ring) => (!largest || ring.length > largest.length ? ring : largest),
          undefined,
        );

      const isSeededTornado = (feature: OlFeature): boolean => {
        if (feature.get?.('outlookType') !== 'tornado') return false;
        if (feature.get?.('probability') !== probability) return false;
        const id = feature.getId?.() ?? feature.get?.('featureId') ?? feature.get?.('id');
        return id === featureId;
      };

      const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap | null }).__gfcE2eFindForecastMap?.();
      if (!map) return null;

      for (const layer of map.getLayers().getArray()) {
        const features = (layer.getSource?.()?.getFeatures?.() ?? []) as OlFeature[];
        for (const feature of features) {
          if (!isSeededTornado(feature)) continue;
          const ring = pickLargestOuterRing(outerRings(feature.getGeometry?.()));
          if (ring?.length) return ring;
        }
      }
      return null;
    },
    { probability: LANDMASK_SLIVER_PROBABILITY, featureId: LANDMASK_SLIVER_FEATURE_ID },
  );

export type LandmaskSliverVertexDragPoints = {
  start: { x: number; y: number };
  end: { x: number; y: number };
};

/**
 * Reads the seeded tornado vertex and converts it to screen drag points in one browser round-trip
 * so the ring and pixel coordinates cannot drift between polls.
 */
// @codescene(disable:"Complex Method", disable:"Large Method", disable:"Complex Conditional")
export const readLandmaskSliverVertexDragPoints = async (
  page: Page,
  vertexIndex: number,
  pixelDx: number,
  pixelDy: number,
): Promise<LandmaskSliverVertexDragPoints | null> =>
  page.evaluate(
    ({ probability, featureId, vertexIndex: index, pixelDx: dx, pixelDy: dy }) => {
      type OlGeometry = {
        getType?: () => string;
        getCoordinates?: () => number[][][] | number[][][][];
      };
      type OlFeature = {
        get?: (key: string) => unknown;
        getId?: () => unknown;
        getGeometry?: () => OlGeometry | undefined;
      };

      const outerRings = (geometry: OlGeometry | undefined): number[][][] => {
        const geomType = geometry?.getType?.();
        const coordinates = geometry?.getCoordinates?.();
        if (!coordinates) return [];
        if (geomType === 'Polygon') {
          const outer = (coordinates as number[][][])[0];
          return outer ? [outer] : [];
        }
        if (geomType === 'MultiPolygon') {
          return (coordinates as number[][][][])
            .map((polygon) => polygon[0])
            .filter((ring): ring is number[][] => Boolean(ring?.length));
        }
        return [];
      };

      const pickLargestOuterRing = (rings: number[][][]): number[][] | undefined =>
        rings.reduce<number[][] | undefined>(
          (largest, ring) => (!largest || ring.length > largest.length ? ring : largest),
          undefined,
        );

      const isSeededTornado = (feature: OlFeature): boolean => {
        if (feature.get?.('outlookType') !== 'tornado') return false;
        if (feature.get?.('probability') !== probability) return false;
        const id = feature.getId?.() ?? feature.get?.('featureId') ?? feature.get?.('id');
        return id === featureId;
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
      if (!ring || ring.length <= index) return null;

      const vertex = ring[index];
      if (!vertex || vertex.length < 2) return null;
      if (!Number.isFinite(vertex[0]) || !Number.isFinite(vertex[1])) return null;

      const pixel = map.getPixelFromCoordinate([vertex[0], vertex[1]]);
      if (!pixel || pixel.length < 2) return null;
      if (!Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) return null;

      const rect = map.getTargetElement().getBoundingClientRect();
      const startPoint = { x: rect.left + pixel[0], y: rect.top + pixel[1] };
      return { start: startPoint, end: { x: startPoint.x + dx, y: startPoint.y + dy } };
    },
    {
      probability: LANDMASK_SLIVER_PROBABILITY,
      featureId: LANDMASK_SLIVER_FEATURE_ID,
      vertexIndex,
      pixelDx,
      pixelDy,
    },
  );
