import type { Page } from '@playwright/test';
import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_PROBABILITY,
} from '../fixtures/landmaskSliverOutlook';
import {
  evaluateLandmaskSliverOl,
  type LandmaskSliverVertexDragPoints,
} from './landmaskSliverOlPageFn';

export type { LandmaskSliverVertexDragPoints };

const LANDMASK_SLIVER_OL_MATCH_ARGS = {
  probability: LANDMASK_SLIVER_PROBABILITY,
  featureId: LANDMASK_SLIVER_FEATURE_ID,
} as const;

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

const isFiniteCoordinate = (pt: unknown): pt is number[] =>
  Array.isArray(pt)
  && pt.length >= 2
  && typeof pt[0] === 'number'
  && typeof pt[1] === 'number'
  && Number.isFinite(pt[0])
  && Number.isFinite(pt[1]);

// @codescene(disable:"Complex Conditional")
const isCoordinateRing = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.length > 0 && value.every(isFiniteCoordinate);

/**
 * Reads the seeded tornado outer ring from OpenLayers (EPSG:3857).
 */
export const readTornadoRingFromOpenLayers = async (page: Page): Promise<number[][] | null> => {
  const result = await page.evaluate(evaluateLandmaskSliverOl, LANDMASK_SLIVER_OL_MATCH_ARGS);
  return isCoordinateRing(result) ? result : null;
};

/**
 * Reads the seeded tornado vertex and converts it to screen drag points in one browser round-trip.
 */
export const readLandmaskSliverVertexDragPoints = async (
  page: Page,
  vertexIndex: number,
  pixelDx: number,
  pixelDy: number,
): Promise<LandmaskSliverVertexDragPoints | null> => {
  const result = await page.evaluate(evaluateLandmaskSliverOl, {
    ...LANDMASK_SLIVER_OL_MATCH_ARGS,
    vertexIndex,
    pixelDx,
    pixelDy,
  });
  return isDragPoints(result) ? result : null;
};