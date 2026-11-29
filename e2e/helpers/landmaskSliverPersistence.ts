import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import {
  RING_MIN_POSITIONS,
  extractRingsFromOutlookGeometry,
  pickLargestOuterRingFromOutlookGeometry,
  pickLargestRing,
} from './landmaskSliverGeometry';
import { geometryIsValidOutlook, parsePersistedTornadoAutosave } from './landmaskSliverAutosave';

export const LANDMASK_SLIVER_USER_ID = 'local-test-premium';
export const LANDMASK_SLIVER_FORECAST_STORAGE_KEY =
  `forecastData:user-${encodeURIComponent(LANDMASK_SLIVER_USER_ID)}`;

const readPersistedTornadoAutosaveSnapshot = async (page: Page) => {
  const raw = await page.evaluate((storageKey) => localStorage.getItem(storageKey), LANDMASK_SLIVER_FORECAST_STORAGE_KEY);
  return parsePersistedTornadoAutosave(raw);
};

type OutlookGeometry = ReturnType<typeof parsePersistedTornadoAutosave>['geometries'][number];

export const readPersistedTornadoGeometries = async (page: Page): Promise<OutlookGeometry[]> =>
  (await readPersistedTornadoAutosaveSnapshot(page)).geometries;

export const readPersistedOutlookGeometry = async (page: Page): Promise<OutlookGeometry | null> =>
  (await readPersistedTornadoAutosaveSnapshot(page)).primary;

export const readPersistedOutlookRings = async (page: Page): Promise<number[][][]> => {
  const geometry = await readPersistedOutlookGeometry(page);
  return extractRingsFromOutlookGeometry(geometry);
};

/** Reads the same outer ring OpenLayers drag uses (largest piece after trim). */
export const readTornadoOuterRing = async (page: Page): Promise<number[][] | null> => {
  const geometry = await readPersistedOutlookGeometry(page);
  return pickLargestOuterRingFromOutlookGeometry(geometry);
};

export const assertValidPersistedOutlook = async (page: Page): Promise<void> => {
  let snapshot = await readPersistedTornadoAutosaveSnapshot(page);
  await expect.poll(async () => {
    snapshot = await readPersistedTornadoAutosaveSnapshot(page);
    return snapshot.geometries.length > 0 && snapshot.geometries.every(geometryIsValidOutlook);
  }, { timeout: 15_000 }).toBe(true);

  const { geometries, primary } = snapshot;
  expect(geometries.length).toBeGreaterThan(0);
  for (const geometry of geometries) {
    expect(geometryIsValidOutlook(geometry)).toBe(true);
  }

  const rings = extractRingsFromOutlookGeometry(primary);
  const primaryRing = pickLargestRing(rings);
  expect(primaryRing).not.toBeNull();
  expect(primaryRing!.length).toBeGreaterThanOrEqual(RING_MIN_POSITIONS);
};
