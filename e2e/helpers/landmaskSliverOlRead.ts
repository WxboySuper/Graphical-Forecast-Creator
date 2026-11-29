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

const isDragPoints = (value: unknown): value is LandmaskSliverVertexDragPoints => {
  if (!value || typeof value !== 'object') return false;
  return 'start' in value && 'end' in value;
};

const isCoordinateRing = (value: unknown): value is number[][] =>
  Array.isArray(value)
  && (value.length === 0 || Array.isArray(value[0]));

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