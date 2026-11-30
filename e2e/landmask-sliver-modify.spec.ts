/**
 * Regression: coastal outlook modify with auto land-mask trim must not throw invalid-polygon sliver errors (GFC-WEB-1C).
 */
import { test, expect } from '@playwright/test';
import {
  assertNoInvalidPolygonSignals,
  assertValidPersistedOutlook,
  dragLandmaskSliverVertex,
  installLandmaskSliverObservers,
  teardownLandmaskSliverObservers,
  openSevereForecastWithLandMaskTrim,
  readLandmaskObservers,
  readTornadoOuterRing,
  readTornadoRingFromOpenLayers,
  seedLandmaskSliverForecast,
} from './helpers/landmaskSliverMap';

test.describe('land-mask sliver modify regression', () => {
  test.afterEach(async ({ page }) => {
    await teardownLandmaskSliverObservers(page);
  });

  test('coastal vertex edit with auto-trim persists geometry without invalid polygon errors', async ({ page }) => {
    test.setTimeout(120_000);

    await installLandmaskSliverObservers(page);
    await seedLandmaskSliverForecast(page);
    await openSevereForecastWithLandMaskTrim(page);

    const beforeRing = await readTornadoOuterRing(page);
    expect(beforeRing).not.toBeNull();
    expect(beforeRing!.length).toBeGreaterThanOrEqual(4);

    await expect.poll(async () => readTornadoRingFromOpenLayers(page), { timeout: 15_000 }).not.toBeNull();
    const mapRingBeforeDrag = await readTornadoRingFromOpenLayers(page);

    await dragLandmaskSliverVertex(page);

    await expect
      .poll(async () => readTornadoRingFromOpenLayers(page), { timeout: 10_000 })
      .not.toEqual(mapRingBeforeDrag);

    await expect
      .poll(async () => readTornadoOuterRing(page), { timeout: 15_000 })
      .not.toEqual(beforeRing);

    const afterRing = await readTornadoOuterRing(page);
    expect(afterRing).not.toBeNull();
    expect(afterRing!.length).toBeGreaterThanOrEqual(4);

    await assertValidPersistedOutlook(page);

    const { consoleErrors, overflowed } = await readLandmaskObservers(page);
    assertNoInvalidPolygonSignals(consoleErrors, overflowed);
  });
});
