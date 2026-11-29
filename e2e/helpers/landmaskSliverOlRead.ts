import type { Page } from '@playwright/test';
import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_PROBABILITY,
} from '../fixtures/landmaskSliverOutlook';
import type { E2eForecastMap } from './e2eForecastMap';

/**
 * Reads the seeded tornado outer ring from OpenLayers (EPSG:3857).
 * The fixture seeds one tornado polygon; when trim yields MultiPolygon we target the first piece's outer ring (same vertex index on the seeded feature).
 */
export const readTornadoRingFromOpenLayers = async (page: Page): Promise<number[][] | null> =>
  page.evaluate(
    ({ probability, featureId }) => {
      const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap }).__gfcE2eFindForecastMap?.();
      if (!map) return null;
      for (const layer of map.getLayers().getArray()) {
        const features = layer.getSource?.()?.getFeatures?.() ?? [];
        for (const feature of features) {
          const outlookType = feature.get?.('outlookType');
          const bucketProbability = feature.get?.('probability');
          const id = feature.get?.('id');
          if (bucketProbability !== probability || outlookType !== 'tornado') continue;
          if (id !== undefined && id !== featureId) continue;
          const geometry = feature.getGeometry?.();
          const geomType = geometry?.getType?.();
          const coordinates = geometry?.getCoordinates?.();
          if (!coordinates) continue;
          let firstRing: number[][] | undefined;
          if (geomType === 'Polygon') {
            firstRing = (coordinates as number[][][])[0];
          } else if (geomType === 'MultiPolygon') {
            firstRing = (coordinates as number[][][][])[0]?.[0];
          }
          if (firstRing?.length) return firstRing;
        }
      }
      return null;
    },
    { probability: LANDMASK_SLIVER_PROBABILITY, featureId: LANDMASK_SLIVER_FEATURE_ID },
  );