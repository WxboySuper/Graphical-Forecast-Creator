import { privacyPolicyAcceptedVersion } from './testSetup';
import { expect, test } from '@playwright/test';
import {
  dragLandmaskSliverVertex,
  installLandmaskSliverObservers,
  openSevereForecastWithLandMaskTrim,
  readTornadoOuterRing,
  readTornadoRingFromOpenLayers,
  teardownLandmaskSliverObservers,
} from './helpers/landmaskSliverMap';
import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_MAP_VIEW,
  LANDMASK_SLIVER_PROBABILITY,
  LANDMASK_SLIVER_SEED_RING,
} from './fixtures/landmaskSliverOutlook';
import { createForecastWorkspaceSave } from '../src/utils/forecastWorkspaceEnvelope';
import { LANDMASK_SLIVER_FORECAST_STORAGE_KEY } from './helpers/landmaskSliverPersistence';

const severeUrl = '/forecast/severe?localBetaBypass=true&localTestAccount=premium';
const autosaveKey = LANDMASK_SLIVER_FORECAST_STORAGE_KEY;
const seedTimestamp = '2026-01-15T12:00:00.000Z';
const seedPayload = createForecastWorkspaceSave('severe', {
  version: '1.0.0',
  type: 'forecast-cycle',
  timestamp: seedTimestamp,
  forecastCycle: {
    days: {
      1: {
        day: 1,
        metadata: {
          issueDate: seedTimestamp,
          validDate: seedTimestamp,
          issuanceTime: '1200',
          lowProbabilityOutlooks: [],
          outlookOpacities: { tornado: 0.55 },
        },
        data: {
          tornado: [[LANDMASK_SLIVER_PROBABILITY, [{
            type: 'Feature',
            id: LANDMASK_SLIVER_FEATURE_ID,
            properties: { outlookType: 'tornado', probability: LANDMASK_SLIVER_PROBABILITY, isSignificant: false },
            geometry: { type: 'Polygon', coordinates: [LANDMASK_SLIVER_SEED_RING] },
          }]]],
        },
      },
    },
    currentDay: 1,
    cycleDate: seedTimestamp.slice(0, 10),
  },
  mapView: LANDMASK_SLIVER_MAP_VIEW,
});

const seedDisposableForecast = async (page: import('@playwright/test').Page): Promise<void> => {
  await page.addInitScript(({ payload, storageKey, privacyVersion }) => {
    if (sessionStorage.getItem('gfc-autosave-repro-seeded') === 'true') return;
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('gfc-local-beta-bypass', 'true');
    localStorage.setItem('gfc-tos-accepted', '4');
    localStorage.setItem('gfc-privacy-policy-accepted', privacyVersion);
    localStorage.setItem('gfc-telemetry-consent', 'denied');
    localStorage.setItem(storageKey, JSON.stringify(payload));
    sessionStorage.setItem('gfc-autosave-repro-seeded', 'true');
  }, { payload: seedPayload, storageKey: autosaveKey, privacyVersion: privacyPolicyAcceptedVersion });
};

test.describe('Severe autosave reopen repro', () => {
  test.setTimeout(120_000);

  test.afterEach(async ({ page }) => {
    if (!page.isClosed()) await teardownLandmaskSliverObservers(page);
  });

  test('keeps an edit after the full autosave delay, reload, and editor reopen', async ({ page }) => {
    await installLandmaskSliverObservers(page);
    await seedDisposableForecast(page);
    await openSevereForecastWithLandMaskTrim(page);
    const original = await readTornadoOuterRing(page);
    expect(original).not.toBeNull();

    await dragLandmaskSliverVertex(page);
    const editedMapRing = await readTornadoRingFromOpenLayers(page);
    expect(editedMapRing).not.toBeNull();
    expect(editedMapRing).not.toEqual(original);
    await expect.poll(() => readTornadoOuterRing(page), { timeout: 20_000 }).not.toEqual(original);
    const saved = await readTornadoOuterRing(page);
    expect(saved).not.toBeNull();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.map-container .ol-viewport')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => readTornadoOuterRing(page), { timeout: 10_000 }).toEqual(saved);

    await page.getByRole('link', { name: 'Home' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => readTornadoOuterRing(page), { timeout: 10_000 }).toEqual(saved);
    await page.keyboard.press('Control+1');
    await expect(page).toHaveURL(/\/forecast\/severe/);
    await expect(page.locator('.map-container .ol-viewport')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => readTornadoOuterRing(page), { timeout: 10_000 }).toEqual(saved);
  });

  test('flushes a pending edit when the page reloads before the five-second debounce', async ({ page }) => {
    await installLandmaskSliverObservers(page);
    await seedDisposableForecast(page);
    await openSevereForecastWithLandMaskTrim(page);
    const original = await readTornadoOuterRing(page);
    expect(original).not.toBeNull();

    await dragLandmaskSliverVertex(page);
    const edited = await readTornadoRingFromOpenLayers(page);
    expect(edited).not.toBeNull();
    expect(edited).not.toEqual(original);
    expect(await readTornadoOuterRing(page)).toEqual(original);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.map-container .ol-viewport')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => readTornadoOuterRing(page), { timeout: 10_000 }).not.toEqual(original);
    await expect.poll(() => readTornadoRingFromOpenLayers(page), { timeout: 10_000 }).toEqual(edited);
  });

  test('flushes a pending edit when the tab closes before the five-second debounce', async ({ page, context }) => {
    await installLandmaskSliverObservers(page);
    await seedDisposableForecast(page);
    await openSevereForecastWithLandMaskTrim(page);
    const original = await readTornadoOuterRing(page);
    expect(original).not.toBeNull();

    await dragLandmaskSliverVertex(page);
    const edited = await readTornadoRingFromOpenLayers(page);
    expect(edited).not.toBeNull();
    expect(edited).not.toEqual(original);
    expect(await readTornadoOuterRing(page)).toEqual(original);
    await page.close();

    const reopened = await context.newPage();
    await installLandmaskSliverObservers(reopened);
    await reopened.addInitScript((privacyVersion: string) => {
      localStorage.setItem('gfc-local-beta-bypass', 'true');
      localStorage.setItem('gfc-tos-accepted', '4');
      localStorage.setItem('gfc-privacy-policy-accepted', privacyVersion);
      localStorage.setItem('gfc-telemetry-consent', 'denied');
    }, privacyPolicyAcceptedVersion);
    await reopened.goto(severeUrl, { waitUntil: 'domcontentloaded' });
    await expect(reopened.locator('.map-container .ol-viewport')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => readTornadoOuterRing(reopened), { timeout: 10_000 }).not.toEqual(original);
    await expect.poll(() => readTornadoRingFromOpenLayers(reopened), { timeout: 10_000 }).toEqual(edited);
  });
});
