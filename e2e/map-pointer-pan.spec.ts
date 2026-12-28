import { test, expect, type Page } from '@playwright/test';
import { prepareAppState } from './testSetup';

const WORKSPACES = [
  { name: 'Severe', path: '/forecast/severe?localBetaBypass=true' },
  { name: 'Winter', path: '/forecast/winter?localBetaBypass=true' },
] as const;

test.describe('Map pointer controls without keyboard focus', () => {
  for (const workspace of WORKSPACES) {
    test(`${workspace.name} map pans on every mouse drag`, async ({ page }) => {
      await openMap(page, workspace.path);
      for (const distance of [-200, 200, -200]) {
        const before = await mapImage(page);
        await dragMap(page, distance);
        await expect.poll(async () => (await mapImage(page)).equals(before)).toBe(false);
      }
    });

    test(`${workspace.name} map zooms with the wheel`, async ({ page }) => {
      await openMap(page, workspace.path);
      const before = await mapImage(page);
      await page.mouse.wheel(0, -400);
      await expect.poll(async () => (await mapImage(page)).equals(before)).toBe(false);
    });
  }
});

async function openMap(page: Page, path: string): Promise<void> {
  await prepareAppState(page);
  await page.goto(path);
  await page.locator('.ol-viewport canvas').first().waitFor();
  const center = await mapCenter(page);
  await page.mouse.move(center.x, center.y);
  // Wait for the basemap to stop loading so a later change can only come from input.
  let previous = await mapImage(page);
  await expect
    .poll(
      async () => {
        const next = await mapImage(page);
        const settled = next.equals(previous);
        previous = next;
        return settled;
      },
      { intervals: [1000], timeout: 20000 },
    )
    .toBe(true);
}

async function mapCenter(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await page.locator('.ol-viewport').first().boundingBox();
  if (!box) throw new Error('map is not visible');
  return { x: box.x + box.width * 0.55, y: box.y + box.height * 0.4, width: box.width, height: box.height };
}

async function mapImage(page: Page): Promise<Buffer> {
  const center = await mapCenter(page);
  return page.screenshot({ clip: { x: center.x - 150, y: center.y - 80, width: 300, height: 160 } });
}

async function dragMap(page: Page, distance: number): Promise<void> {
  const center = await mapCenter(page);
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + distance, center.y, { steps: 20 });
  await page.mouse.up();
}
