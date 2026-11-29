import type { Page } from '@playwright/test';
import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_PROBABILITY,
} from '../fixtures/landmaskSliverOutlook';
import {
  evaluateLandmaskSliverOlRead,
  type LandmaskSliverVertexDragPoints,
} from './landmaskSliverOlPageFn';

export type { LandmaskSliverVertexDragPoints };

/**
 * Reads the seeded tornado outer ring from OpenLayers (EPSG:3857).
 * The fixture seeds one tornado polygon; when trim yields MultiPolygon we target the largest piece's outer ring.
 */
export const readTornadoRingFromOpenLayers = async (page: Page): Promise<number[][] | null> =>
  page.evaluate(evaluateLandmaskSliverOlRead, {
    probability: LANDMASK_SLIVER_PROBABILITY,
    featureId: LANDMASK_SLIVER_FEATURE_ID,
  }) as Promise<number[][] | null>;

/**
 * Reads the seeded tornado vertex and converts it to screen drag points in one browser round-trip
 * so the ring and pixel coordinates cannot drift between polls.
 */
export const readLandmaskSliverVertexDragPoints = async (
  page: Page,
  vertexIndex: number,
  pixelDx: number,
  pixelDy: number,
): Promise<LandmaskSliverVertexDragPoints | null> =>
  page.evaluate(evaluateLandmaskSliverOlRead, {
    probability: LANDMASK_SLIVER_PROBABILITY,
    featureId: LANDMASK_SLIVER_FEATURE_ID,
    vertexIndex,
    pixelDx,
    pixelDy,
  }) as Promise<LandmaskSliverVertexDragPoints | null>;