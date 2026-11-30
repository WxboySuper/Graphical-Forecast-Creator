/**
 * Regression: coastal outlook modify with auto land-mask trim must not throw invalid-polygon sliver errors (GFC-WEB-1C).
 */
import { test, expect } from '@playwright/test';
import { booleanPointInPolygon, point } from '@turf/turf';
import type { Polygon } from 'geojson';
import { pickLargestOpenLayersRing, pickLargestRing } from './helpers/landmaskSliverGeometry';
import { parsePersistedTornadoAutosave } from './helpers/landmaskSliverAutosave';
import { evaluateLandmaskSliverOl } from './helpers/landmaskSliverOlPageFn';
import {
  isLandmaskSliverOuterRingCandidate,
  LANDMASK_SLIVER_E2E_OL_CLOSURE_EPS,
  LANDMASK_SLIVER_E2E_OL_DISTINCT_VERTEX_EPS,
  LANDMASK_SLIVER_E2E_RING_MIN,
} from './helpers/landmaskSliverRingCandidate';
import { RING_COORDINATE_EPSILON } from '../src/utils/outlookPolygonMasking/dropDegenerateClipRings';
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
import { readPersistedOutlookGeometry } from './helpers/landmaskSliverPersistence';

test.describe('land-mask sliver modify regression', () => {
  test.afterEach(async ({ page }) => {
    await teardownLandmaskSliverObservers(page);
  });

  test('rejects unsupported single-day autosaves with a specific error', () => {
    const singleDaySave = JSON.stringify({
      version: '1.0.0',
      timestamp: '2026-01-15T12:00:00.000Z',
      type: 'single-day',
      outlooks: {},
    });
    expect(() => parsePersistedTornadoAutosave(singleDaySave))
      .toThrow('Persisted single-day payload is unsupported for tornado day 1');
  });

  test('reports malformed single-day autosaves as invalid', () => {
    const malformedSingleDaySave = JSON.stringify({
      version: '1.0.0',
      timestamp: '2026-01-15T12:00:00.000Z',
      type: 'single-day',
    });
    expect(() => parsePersistedTornadoAutosave(malformedSingleDaySave))
      .toThrow('Persisted forecast payload is invalid');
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
    await dragLandmaskSliverVertex(page);

    await expect
      .poll(async () => readTornadoOuterRing(page), { timeout: 15_000 })
      .not.toEqual(beforeRing);

    const afterRing = await readTornadoOuterRing(page);
    expect(afterRing).not.toBeNull();
    expect(afterRing!.length).toBeGreaterThanOrEqual(4);

    const savedGeometry = await readPersistedOutlookGeometry(page);
    expect(
      booleanPointInPolygon(point([-88.1, 30.3]), savedGeometry as Polygon),
      'auto-trim should remove this known offshore point from the saved Gulf-coast outlook',
    ).toBe(false);

    await assertValidPersistedOutlook(page);

    const { consoleErrors, overflowed } = await readLandmaskObservers(page);
    assertNoInvalidPolygonSignals(consoleErrors, overflowed);
  });

  test('browser OpenLayers ring selection matches the Node candidate predicate', async ({ page }) => {
    await page.evaluate(() => {
      const testWindow = window as Window & {
        __gfcE2eLastDragError?: string;
        __gfcE2eLastOlReadError?: string;
      };
      testWindow.__gfcE2eLastDragError = 'stale drag error';
      testWindow.__gfcE2eLastOlReadError = 'stale read error';
    });
    const rings = [
      [[0, 0], [1e308, 0], [1e308, 1e308], [0, 0]],
      [[0, 0], [10, 0], [10, 10], [0, 0]],
      [[0, 0], [10, 0], [10, 10], [0, 0], [0, 0]],
      [[0, 0], [1e-5, 0], [2e-5, 0], [0, 0]],
      [[0, 0], [4, 0], [4, 4], [0, 0]],
    ];
    const selectedInBrowser = await page.evaluate(evaluateLandmaskSliverOl, {
      probability: '2%',
      featureId: 'alignment-fixture',
      ringMinPositions: LANDMASK_SLIVER_E2E_RING_MIN,
      ringClosureEpsilonMeters: LANDMASK_SLIVER_E2E_OL_CLOSURE_EPS,
      ringDistinctVertexEpsilonMeters: LANDMASK_SLIVER_E2E_OL_DISTINCT_VERTEX_EPS,
      candidateRings: rings,
    });

    expect(selectedInBrowser).toEqual(pickLargestOpenLayersRing(rings));
    const clearedDiagnostics = await page.evaluate(() => {
      const testWindow = window as Window & {
        __gfcE2eLastDragError?: string;
        __gfcE2eLastOlReadError?: string;
      };
      return [testWindow.__gfcE2eLastDragError ?? null, testWindow.__gfcE2eLastOlReadError ?? null];
    });
    expect(clearedDiagnostics).toEqual([null, null]);

    const selectedWithProductionEpsilon = await page.evaluate(evaluateLandmaskSliverOl, {
      probability: '2%',
      featureId: 'alignment-fixture',
      ringMinPositions: LANDMASK_SLIVER_E2E_RING_MIN,
      ringClosureEpsilonMeters: RING_COORDINATE_EPSILON,
      ringDistinctVertexEpsilonMeters: RING_COORDINATE_EPSILON,
      candidateRings: rings,
    });
    const productionCandidates = rings.filter(isLandmaskSliverOuterRingCandidate);
    expect(selectedWithProductionEpsilon).toEqual(pickLargestRing(productionCandidates));
  });
});
