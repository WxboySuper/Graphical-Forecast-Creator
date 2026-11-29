/**
 * Regression: coastal outlook modify with auto land-mask trim must not throw invalid-polygon sliver errors (GFC-WEB-1C).
 */
import { test, expect } from '@playwright/test';
import {
  assertNoInvalidPolygonSignals,
  assertValidPersistedOutlook,
  dragLandmaskSliverVertex,
  installLandmaskSliverObservers,
  openSevereForecastWithLandMaskTrim,
  readLandmaskObservers,
  readTornadoRing,
  readTornadoRingFromOpenLayers,
  seedLandmaskSliverForecast,
} from './helpers/landmaskSliverMap';

test.describe('land-mask sliver modify regression', () => {
  test('coastal vertex edit with auto-trim persists geometry without invalid polygon errors', async ({ page }) => {
    test.setTimeout(120_000);

    await installLandmaskSliverObservers(page);
    await seedLandmaskSliverForecast(page);
    await openSevereForecastWithLandMaskTrim(page);

    const beforeRing = await readTornadoRing(page);
    expect(beforeRing.length).toBeGreaterThanOrEqual(4);

    const mapRingBeforeDrag = await readTornadoRingFromOpenLayers(page);
    expect(mapRingBeforeDrag).not.toBeNull();

    await dragLandmaskSliverVertex(page);

    await expect
      .poll(async () => readTornadoRingFromOpenLayers(page), { timeout: 10_000 })
      .not.toEqual(mapRingBeforeDrag);

    await expect
      .poll(async () => readTornadoRing(page), { timeout: 15_000 })
      .not.toEqual(beforeRing);

    const afterRing = await readTornadoRing(page);
    expect(afterRing.length).toBeGreaterThanOrEqual(4);

    await assertValidPersistedOutlook(page);

    const { consoleErrors, sentryEvents } = await readLandmaskObservers(page);
    assertNoInvalidPolygonSignals(consoleErrors, sentryEvents);

    const modifySentry = sentryEvents.filter((event) => event.tag === 'modify-outlook');
    expect(modifySentry.some((event) => /invalid polygon/i.test(event.message))).toBe(false);
  });
});