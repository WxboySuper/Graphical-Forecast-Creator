import { test, expect, type Locator } from '@playwright/test';
import { prepareAppState } from './testSetup';

const LAYOUTS = ['sidebar', 'bottom'] as const;
const VIEWPORTS = [{ width: 390, height: 844 }, { width: 800, height: 600 }] as const;

const boxesOverlap = (
  first: { x: number; y: number; width: number; height: number },
  second: { x: number; y: number; width: number; height: number },
): boolean =>
  first.x < second.x + second.width
  && second.x < first.x + first.width
  && first.y < second.y + second.height
  && second.y < first.y + first.height;

/** Reads the visible box of a locator, failing the test when it has none. */
const requireBox = async (locator: Locator) => {
  const box = await locator.boundingBox();
  expect(box, 'element should have a layout box').not.toBeNull();
  return box!;
};

test.describe('Winter narrow layouts', () => {
  for (const layout of LAYOUTS) {
    for (const viewport of VIEWPORTS) {
      test(`${layout} opens on the map at ${viewport.width}px`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await prepareAppState(page);
        await page.goto(`/forecast/winter?localBetaBypass=true&winterLayout=${layout}`);

        const toolbar = page.getByRole('toolbar', { name: 'Winter map tools' });
        await expect(toolbar).toBeVisible({ timeout: 15_000 });
        await expect(page.getByRole('heading', { name: 'Forecast snow and ice your way' })).toHaveCount(0);

        const layoutSwitch = page.getByRole('group', { name: 'Winter layout' });
        expect(boxesOverlap(await requireBox(toolbar), await requireBox(layoutSwitch)), 'map toolbar is covered').toBe(false);
      });
    }
  }

  test('the sample storm loads from Save / JSON', async ({ page }) => {
    await prepareAppState(page);
    await page.goto('/forecast/winter?localBetaBypass=true&winterLayout=bottom');

    await page.getByRole('button', { name: 'Save / JSON' }).click();
    await page.getByRole('button', { name: 'Load the sample storm' }).click();
    await expect(page.getByText('Loaded the sample storm')).toBeVisible();
  });
});
