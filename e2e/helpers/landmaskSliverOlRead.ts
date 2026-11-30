import type { Page } from '@playwright/test';
import { booleanValid, polygon } from '@turf/turf';
import type { Position } from 'geojson';
import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_PROBABILITY,
} from '../fixtures/landmaskSliverOutlook';
import {
  isLandmaskSliverOpenLayersOuterRingCandidate,
  LANDMASK_SLIVER_E2E_OL_CLOSURE_EPS,
  LANDMASK_SLIVER_E2E_OL_DISTINCT_VERTEX_EPS,
  LANDMASK_SLIVER_E2E_RING_MIN,
} from './landmaskSliverRingCandidate';
import {
  evaluateLandmaskSliverOl,
  type LandmaskSliverVertexDragPoints,
} from './landmaskSliverOlPageFn';

export type { LandmaskSliverVertexDragPoints };

const LANDMASK_SLIVER_OL_MATCH_ARGS = {
  probability: LANDMASK_SLIVER_PROBABILITY,
  featureId: LANDMASK_SLIVER_FEATURE_ID,
  ringMinPositions: LANDMASK_SLIVER_E2E_RING_MIN,
  ringClosureEpsilonMeters: LANDMASK_SLIVER_E2E_OL_CLOSURE_EPS,
  ringDistinctVertexEpsilonMeters: LANDMASK_SLIVER_E2E_OL_DISTINCT_VERTEX_EPS,
} as const;

const assertValidDragArguments = (vertexIndex: number, pixelDx: number, pixelDy: number): void => {
  if (!Number.isInteger(vertexIndex)) {
    throw new Error(`Land-mask drag vertex index must be an integer: ${vertexIndex}`);
  }
  if (vertexIndex < 0) {
    throw new Error(`Land-mask drag vertex index must be non-negative: ${vertexIndex}`);
  }
  if (!Number.isFinite(pixelDx) || !Number.isFinite(pixelDy)) {
    throw new Error(`Invalid land-mask drag arguments: vertex=${vertexIndex}, dx=${pixelDx}, dy=${pixelDy}`);
  }
};

const isScreenPoint = (value: unknown): value is { x: number; y: number } => {
  if (!value || typeof value !== 'object') return false;
  const point = value as { x?: unknown; y?: unknown };
  return (
    typeof point.x === 'number'
    && typeof point.y === 'number'
    && Number.isFinite(point.x)
    && Number.isFinite(point.y)
  );
};

const isDragPoints = (value: unknown): value is LandmaskSliverVertexDragPoints => {
  if (!value || typeof value !== 'object') return false;
  const points = value as { start?: unknown; end?: unknown };
  return isScreenPoint(points.start) && isScreenPoint(points.end);
};

const isCoordinateRing = (value: unknown): value is number[][] =>
  Array.isArray(value) && isLandmaskSliverOpenLayersOuterRingCandidate(value);

/** Reads a valid seeded tornado outer ring from OpenLayers (EPSG:3857). */
export const readTornadoRingFromOpenLayers = async (page: Page): Promise<number[][] | null> => {
  const result = await page.evaluate(evaluateLandmaskSliverOl, LANDMASK_SLIVER_OL_MATCH_ARGS);
  if (result === null) return null;
  if (!isCoordinateRing(result)) {
    await page.evaluate(() => {
      (window as Window & { __gfcE2eLastOlReadError?: string }).__gfcE2eLastOlReadError =
        'tornado-feature-ring-invalid-candidate';
    });
    return null;
  }
  const firstPosition = result[0];
  if (!firstPosition) {
    await page.evaluate(() => {
      (window as Window & { __gfcE2eLastOlReadError?: string }).__gfcE2eLastOlReadError =
        'tornado-feature-ring-missing-first-position';
    });
    return null;
  }
  const closedRing = [...result.slice(0, -1), firstPosition];
  let isValid = false;
  try {
    isValid = booleanValid(polygon([closedRing as Position[]]));
  } catch {
    isValid = false;
  }
  if (isValid) return result;
  await page.evaluate(() => {
    (window as Window & { __gfcE2eLastOlReadError?: string }).__gfcE2eLastOlReadError =
      'tornado-feature-ring-invalid-geometry';
  });
  return null;
};

/** Returns the latest browser-side OpenLayers read failure when a read returned null. */
export const readLandmaskSliverOlReadError = async (page: Page): Promise<string | null> =>
  page.evaluate(() =>
    (window as Window & { __gfcE2eLastOlReadError?: string }).__gfcE2eLastOlReadError ?? null,
  );

export const readLandmaskSliverDragError = async (page: Page): Promise<string | null> =>
  page.evaluate(() =>
    (window as Window & { __gfcE2eLastDragError?: string }).__gfcE2eLastDragError ?? null,
  );

/**
 * Reads the seeded tornado vertex and converts it to screen drag points in one browser round-trip.
 */
export const readLandmaskSliverVertexDragPoints = async (
  page: Page,
  vertexIndex: number,
  pixelDx: number,
  pixelDy: number,
): Promise<LandmaskSliverVertexDragPoints | null> => {
  assertValidDragArguments(vertexIndex, pixelDx, pixelDy);
  const result = await page.evaluate(evaluateLandmaskSliverOl, {
    ...LANDMASK_SLIVER_OL_MATCH_ARGS,
    vertexIndex,
    pixelDx,
    pixelDy,
  });
  return isDragPoints(result) ? result : null;
};
