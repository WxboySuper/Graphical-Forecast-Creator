import { expect, type Page } from '@playwright/test';
import {
  LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET,
  LANDMASK_SLIVER_VERTEX_INDEX,
} from '../fixtures/landmaskSliverOutlook';
import {
  readLandmaskSliverDragError,
  readLandmaskSliverOlReadError,
  readLandmaskSliverVertexDragPoints,
  readTornadoRingFromOpenLayers,
  type LandmaskSliverVertexDragPoints,
} from './landmaskSliverOlRead';

const dragEndpointsAreFinite = ({ start, end }: LandmaskSliverVertexDragPoints): boolean =>
  Number.isFinite(start.x)
  && Number.isFinite(start.y)
  && Number.isFinite(end.x)
  && Number.isFinite(end.y);

const ringHasFiniteCoordinates = (ring: number[][]): boolean => {
  if (ring.length === 0) return false;
  for (const position of ring) {
    if (position.length < 2) return false;
    if (!Number.isFinite(position[0])) return false;
    if (!Number.isFinite(position[1])) return false;
  }
  return true;
};

const maxNearestDistance = (source: number[][], target: number[][], tolerance: number): number => {
  let maxDistance = 0;
  for (const [x, y] of source) {
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const [otherX, otherY] of target) {
      nearestDistance = Math.min(nearestDistance, Math.hypot(x - otherX, y - otherY));
      if (nearestDistance <= tolerance) break;
    }
    maxDistance = Math.max(maxDistance, nearestDistance);
    if (maxDistance > tolerance) break;
  }
  return maxDistance;
};

const ringsDifferBeyondTolerance = (first: number[][], second: number[][], tolerance = 1e-3): boolean => {
  if (first.length !== second.length) return true;
  if (!ringHasFiniteCoordinates(first)) return true;
  if (!ringHasFiniteCoordinates(second)) return true;
  const firstToSecond = maxNearestDistance(first, second, tolerance);
  const secondToFirst = maxNearestDistance(second, first, tolerance);
  return Math.max(firstToSecond, secondToFirst) > tolerance;
};

const landmaskDragPollMessage = async (page: Page): Promise<string> => {
  try {
    const [dragError, readError] = await Promise.all([
      readLandmaskSliverDragError(page),
      readLandmaskSliverOlReadError(page),
    ]);
    return [dragError, readError].filter(Boolean).join('; ') || 'map or tornado feature not ready';
  } catch {
    return 'map page unavailable while collecting drag diagnostics';
  }
};

const readDragPoints = (
  page: Page,
  pixelDx: number,
  pixelDy: number,
) => readLandmaskSliverVertexDragPoints(page, LANDMASK_SLIVER_VERTEX_INDEX, pixelDx, pixelDy);

const readRingBeforeDrag = async (page: Page): Promise<number[][]> => {
  let ring: number[][] | null = null;
  try {
    await expect.poll(async () => {
      ring = await readTornadoRingFromOpenLayers(page);
      return ring !== null;
    }, { timeout: 15_000 }).toBe(true);
  } catch (error) {
    throw new Error(`land-mask sliver ring not ready before drag (${await landmaskDragPollMessage(page)})`, { cause: error });
  }
  if (ring === null) {
    throw new Error(`land-mask sliver ring unavailable before drag (${await landmaskDragPollMessage(page)})`);
  }
  return ring;
};

const readReadyDragPoints = async (page: Page): Promise<LandmaskSliverVertexDragPoints> => {
  const [pixelDx, pixelDy] = LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET;
  let dragPoints: LandmaskSliverVertexDragPoints | null = null;
  try {
    await expect
      .poll(
        async () => {
          const points = await readDragPoints(page, pixelDx, pixelDy);
          if (points !== null && dragEndpointsAreFinite(points)) {
            dragPoints = points;
            return true;
          }
          return false;
        },
        { timeout: 15_000 },
      )
      .toBe(true);
  } catch (error) {
    throw new Error(`land-mask sliver drag points not ready (${await landmaskDragPollMessage(page)})`, {
      cause: error,
    });
  }

  if (dragPoints === null) {
    throw new Error(`Invalid drag screen coordinates (${await landmaskDragPollMessage(page)})`);
  }
  return dragPoints;
};

const performVertexDrag = async (page: Page, points: LandmaskSliverVertexDragPoints): Promise<void> => {
  const { start, end } = points;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  try {
    await page.mouse.move(end.x, end.y, { steps: 20 });
  } finally {
    await page.mouse.up();
  }
};

const assertRingChanged = async (page: Page, beforeDrag: number[][]): Promise<void> => {
  try {
    await expect.poll(async () => {
      const ringAfterDrag = await readTornadoRingFromOpenLayers(page);
      return ringAfterDrag !== null && ringsDifferBeyondTolerance(ringAfterDrag, beforeDrag);
    }, { timeout: 10_000 }).toBe(true);
  } catch (error) {
    throw new Error(`land-mask sliver drag did not change the OpenLayers ring (${await landmaskDragPollMessage(page)})`, {
      cause: error,
    });
  }
};

export const dragLandmaskSliverVertex = async (page: Page): Promise<void> => {
  const panButton = page.getByRole('button', { name: 'Pan map' });
  await expect(panButton).toBeVisible();
  await panButton.click();

  const beforeDrag = await readRingBeforeDrag(page);
  const dragPoints = await readReadyDragPoints(page);
  await performVertexDrag(page, dragPoints);
  await assertRingChanged(page, beforeDrag);

  const tornadoTool = page.getByRole('button', { name: 'Tor', exact: true });
  await expect(tornadoTool).toBeVisible();
  await tornadoTool.click();
};
