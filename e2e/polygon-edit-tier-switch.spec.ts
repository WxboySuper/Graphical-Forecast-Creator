/**
 * Regression for #2561: polygons stay draggable after switching outlook tier.
 * Seeds a 5% and a 10% tornado polygon, then drags a vertex of each after switching
 * the active tier back and forth. Before the fix, OpenLayers Modify kept the index
 * from the tier that was active when the features loaded, so drags panned the map.
 */
import { test, expect, type Page } from '@playwright/test';
import { privacyPolicyAcceptedVersion } from './testSetup';
import { LANDMASK_SLIVER_FORECAST_STORAGE_KEY } from './helpers/landmaskSliverPersistence';
import { createForecastWorkspaceSave } from '../src/utils/forecastWorkspaceEnvelope';
import type { GFCForecastSaveData } from '../src/types/outlooks';

const SEED_ISO = '2026-01-15T12:00:00.000Z';
const FIVE_ID = 'tier-switch-5';
const TEN_ID = 'tier-switch-10';
const FIVE_RING = [
  [-88.35, 30.52],
  [-87.78, 30.52],
  [-87.85, 30.98],
  [-88.42, 30.88],
  [-88.35, 30.52],
];
const TEN_RING = [
  [-88.05, 30.3],
  [-87.5, 30.3],
  [-87.5, 30.65],
  [-88.05, 30.65],
  [-88.05, 30.3],
];

const tornadoFeature = (id: string, probability: string, ring: number[][]) => ({
  type: 'Feature' as const,
  id,
  properties: { outlookType: 'tornado', probability, isSignificant: false },
  geometry: { type: 'Polygon' as const, coordinates: [ring] },
});

const seedForecast = async (page: Page): Promise<void> => {
  const forecast: GFCForecastSaveData = {
    version: '1.0.0',
    type: 'forecast-cycle' as const,
    timestamp: SEED_ISO,
    forecastCycle: {
      days: {
        1: {
          day: 1 as const,
          metadata: {
            issueDate: SEED_ISO,
            validDate: SEED_ISO,
            issuanceTime: '1200',
            lowProbabilityOutlooks: [],
            outlookOpacities: { tornado: 0.55 },
          },
          data: {
            tornado: [
              ['5%', [tornadoFeature(FIVE_ID, '5%', FIVE_RING)]],
              ['10%', [tornadoFeature(TEN_ID, '10%', TEN_RING)]],
            ],
          },
        },
      },
      currentDay: 1 as const,
      cycleDate: SEED_ISO.slice(0, 10),
    },
    mapView: { center: [30.75, -88.08] as [number, number], zoom: 9 },
  };
  const payload = createForecastWorkspaceSave('severe', forecast);
  await page.addInitScript(({ value, storageKey, privacyVersion }) => {
    localStorage.removeItem('forecastData');
    localStorage.removeItem(storageKey);
    localStorage.setItem('gfc-local-beta-bypass', 'true');
    localStorage.setItem('gfc-tos-accepted', '4');
    localStorage.setItem('gfc-privacy-policy-accepted', privacyVersion);
    localStorage.setItem('gfc-telemetry-consent', 'denied');
    localStorage.setItem(storageKey, JSON.stringify(value));
  }, { value: payload, storageKey: LANDMASK_SLIVER_FORECAST_STORAGE_KEY, privacyVersion: privacyPolicyAcceptedVersion });
};

type MapOnPage = {
  getPixelFromCoordinate: (c: number[]) => number[] | undefined;
  getTargetElement: () => HTMLElement;
  getLayers: () => { getArray: () => Array<{ getSource?: () => unknown }> };
};

/** Reads a feature's outer ring (EPSG:3857). Returns null while the map or the feature is not on the page. */
const readRingOnPage = (page: Page, id: string) =>
  page.evaluate((featureId): number[][] | null => {
    type FeatureLike = { getId: () => unknown; getGeometry: () => { getCoordinates: () => number[][][] } | null };
    const map = (window as unknown as { __gfcForecastMap?: MapOnPage }).__gfcForecastMap;
    if (!map) return null;
    const features = map.getLayers().getArray().flatMap((layer) => {
      const source = layer.getSource?.() as { getFeatures?: () => FeatureLike[] } | undefined;
      return source?.getFeatures?.() ?? [];
    });
    const feature = features.find((candidate) => candidate.getId() === featureId);
    return feature?.getGeometry()?.getCoordinates()[0] ?? null;
  }, id);

/** Converts a map coordinate to the screen point it is drawn at. Returns null while the map is not on the page. */
const screenPointOnPage = (page: Page, coordinate: number[]) =>
  page.evaluate((c): { x: number; y: number } | null => {
    const map = (window as unknown as { __gfcForecastMap?: MapOnPage }).__gfcForecastMap;
    const pixel = map?.getPixelFromCoordinate(c);
    if (!map || !pixel) return null;
    const rect = map.getTargetElement().getBoundingClientRect();
    return { x: rect.left + pixel[0], y: rect.top + pixel[1] };
  }, coordinate);

/** Presses at a screen point and drags by a fixed offset, releasing even if the move fails. */
const dragFromPoint = async (page: Page, start: { x: number; y: number }): Promise<void> => {
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  try {
    await page.mouse.move(start.x + 40, start.y + 25, { steps: 20 });
  } finally {
    await page.mouse.up();
  }
};

/** Drags vertex 1 of the named polygon by a fixed screen offset; returns whether the ring changed. */
const dragVertexAndReport = async (page: Page, id: string): Promise<boolean> => {
  const before = await readRingOnPage(page, id);
  expect(before, `ring ${id} is on the map`).toBeTruthy();
  const screen = await screenPointOnPage(page, before![1]);
  expect(screen, `vertex pixel for ${id}`).toBeTruthy();
  await dragFromPoint(page, screen!);

  const after = await readRingOnPage(page, id);
  // A deleted polygon reads as null, which must not count as a successful edit.
  expect(after, `ring ${id} is still on the map`).toBeTruthy();
  return JSON.stringify(after![1]) !== JSON.stringify(before![1]);
};

const selectTierAndPan = async (page: Page, probability: '5%' | '10%'): Promise<void> => {
  await page.getByRole('tab', { name: 'Draw', exact: true }).click();
  await page.getByRole('button', { name: 'Tor', exact: true }).click();
  await page.getByRole('button', { name: probability, exact: true }).click();
  await page.getByRole('button', { name: 'Pan map' }).click();
};

test.describe('polygon edit after tier switch (#2561)', () => {
  test('5% and 10% vertices stay draggable as the active tier changes', async ({ page }) => {
    test.setTimeout(120_000);
    await seedForecast(page);
    await page.goto('/forecast/severe?localBetaBypass=true&localTestAccount=premium', {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.locator('.map-container .ol-viewport')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __gfcForecastMap?: unknown }).__gfcForecastMap)), {
      timeout: 20_000,
    }).toBe(true);

    await selectTierAndPan(page, '5%');
    expect(await dragVertexAndReport(page, FIVE_ID), '5% vertex moves').toBe(true);

    await selectTierAndPan(page, '10%');
    expect(await dragVertexAndReport(page, TEN_ID), '10% vertex moves').toBe(true);

    await selectTierAndPan(page, '5%');
    expect(await dragVertexAndReport(page, FIVE_ID), '5% vertex moves after switching back').toBe(true);
  });
});
