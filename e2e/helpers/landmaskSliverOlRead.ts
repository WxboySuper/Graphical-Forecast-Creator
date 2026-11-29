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
        const id =
          (feature as { getId?: () => unknown }).getId?.()
          ?? feature.get?.('featureId')
          ?? feature.get?.('id');
        return id === featureId;
      };

      const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap }).__gfcE2eFindForecastMap?.();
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