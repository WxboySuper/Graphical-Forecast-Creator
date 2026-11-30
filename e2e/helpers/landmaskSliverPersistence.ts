import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import {
  extractRingsFromOutlookGeometry,
  pickLargestOuterRingFromOutlookGeometry,
} from './landmaskSliverGeometry';
import { getAutoSaveStorageKey } from '../../src/utils/autoSaveStorageKey';
import { createLocalTestUser } from '../../src/lib/localTestAccount';
import {
  parsePersistedTornadoAutosave,
} from './landmaskSliverAutosave';
import type { OutlookGeometry } from './landmaskSliverAutosaveTypes';
import { isValidPersistedOutlookGeometry } from './landmaskSliverGeometryValidation';

export const LANDMASK_SLIVER_USER_ID = createLocalTestUser('premium').uid;
export const LANDMASK_SLIVER_FORECAST_STORAGE_KEY = getAutoSaveStorageKey(LANDMASK_SLIVER_USER_ID, 'severe');

const readPersistedTornadoAutosaveSnapshotOnce = async (page: Page) => {
  const raw = await page.evaluate((storageKey) => {
    try {
      return localStorage.getItem(storageKey);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`localStorage.getItem failed: ${detail}`);
    }
  }, LANDMASK_SLIVER_FORECAST_STORAGE_KEY);
  return parsePersistedTornadoAutosave(raw);
};

const readPersistedTornadoAutosaveSnapshot = async (page: Page) => {
  let snapshot: Awaited<ReturnType<typeof readPersistedTornadoAutosaveSnapshotOnce>> | undefined;
  await expect(async () => {
    snapshot = await readPersistedTornadoAutosaveSnapshotOnce(page);
    expect(snapshot.geometries.length, 'persisted autosave has no tornado geometries').toBeGreaterThan(0);
  }).toPass({ timeout: 15_000 });
  if (!snapshot) throw new Error('Persisted tornado autosave did not become available');
  return snapshot;
};

export const readPersistedTornadoGeometries = async (page: Page): Promise<OutlookGeometry[]> =>
  (await readPersistedTornadoAutosaveSnapshot(page)).geometries;

export const readPersistedOutlookGeometry = async (page: Page): Promise<OutlookGeometry> =>
  (await readPersistedTornadoAutosaveSnapshot(page)).primary;

export const readPersistedOutlookRings = async (page: Page): Promise<number[][][]> =>
  extractRingsFromOutlookGeometry(await readPersistedOutlookGeometry(page));

/** Reads the same outer ring OpenLayers drag uses (largest piece after trim). */
export const readTornadoOuterRing = async (page: Page): Promise<number[][] | null> => {
  const geometry = await readPersistedOutlookGeometry(page);
  return pickLargestOuterRingFromOutlookGeometry(geometry);
};

export const assertValidPersistedOutlook = async (page: Page): Promise<void> => {
  const snapshot = await readPersistedTornadoAutosaveSnapshot(page);
  for (const [index, geometry] of snapshot.geometries.entries()) {
    expect(isValidPersistedOutlookGeometry(geometry), `persisted geometry at index ${index} failed validation`).toBe(true);
  }
};
