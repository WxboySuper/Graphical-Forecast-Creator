import type { Page } from '@playwright/test';
import type { E2eForecastMap } from './e2eForecastMap';

const TORNADO_PROBABILITY = '2%';

/** Reads the seeded tornado outer ring from OpenLayers (EPSG:3857), not WGS84 degrees. */
export const readTornadoRingFromOpenLayers = async (page: Page): Promise<number[][] | null> =>
  page.evaluate((probability) => {
    const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap }).__gfcE2eFindForecastMap?.();
    if (!map) return null;
    const pickOuterRing = (
      geomType: string | undefined,
      coordinates: number[][][] | number[][][][],
    ): number[][] | undefined => {
      if (geomType === 'Polygon') return (coordinates as number[][][])[0];
      if (geomType === 'MultiPolygon') return (coordinates as number[][][][])[0]?.[0];
      return undefined;
    };
    for (const layer of map.getLayers().getArray()) {
      const features = layer.getSource?.()?.getFeatures?.() ?? [];
      for (const feature of features) {
        if (feature.get?.('probability') !== probability || feature.get?.('outlookType') !== 'tornado') {
          continue;
        }
        const geometry = feature.getGeometry?.();
        const coordinates = geometry?.getCoordinates?.();
        const firstRing = pickOuterRing(geometry?.getType?.(), coordinates as number[][][] | number[][][][]);
        if (firstRing?.length) return firstRing;
      }
    }
    return null;
  }, TORNADO_PROBABILITY);