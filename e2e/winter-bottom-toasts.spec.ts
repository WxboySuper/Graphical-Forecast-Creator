import { test, expect, type Locator } from '@playwright/test';
import { prepareAppState } from './testSetup';

const WINTER_BOTTOM_URL = '/forecast/winter?localBetaBypass=true&winterLayout=bottom';
const DESKTOP_VIEWPORT = { width: 1440, height: 900 } as const;
const SHORT_VIEWPORT = { width: 1280, height: 400 } as const;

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

test.describe('Winter bottom layout toasts', () => {
  test('a success toast stays above the bottom dock at desktop width', async ({ page }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT);
    await prepareAppState(page);
    await page.goto(WINTER_BOTTOM_URL);

    await page.getByRole('button', { name: 'Start a forecast' }).click();
    await page.getByRole('tab', { name: 'Windows' }).click();
    await page.getByRole('button', { name: 'New window' }).click();
    const form = page.getByRole('form', { name: 'New time window' });
    await form.getByLabel('Name').fill('Late snow band');
    await form.getByRole('button', { name: 'Create window' }).click();

    const toast = page.locator('.toast', { hasText: 'Created window' });
    await expect(toast).toBeVisible();
    const dock = page.locator('.winter-bottom__dock');
    await expect(dock).toBeVisible();
    expect(boxesOverlap(await requireBox(toast), await requireBox(dock)), 'toast covers the bottom dock').toBe(false);
  });

  test('stacked toasts stay above the bottom dock in a short viewport', async ({ page }) => {
    await page.setViewportSize(SHORT_VIEWPORT);
    await prepareAppState(page);
    await page.goto(WINTER_BOTTOM_URL);

    await page.getByRole('button', { name: 'Start a forecast' }).click();
    await page.getByRole('tab', { name: 'Windows' }).click();
    for (const name of ['Late snow band', 'Early sleet band', 'Mid ice band']) {
      await page.getByRole('button', { name: 'New window' }).click();
      const form = page.getByRole('form', { name: 'New time window' });
      await form.getByLabel('Name').fill(name);
      await form.getByRole('button', { name: 'Create window' }).click();
    }

    await expect(page.locator('.toast', { hasText: 'Created window' })).toHaveCount(3);
    const stack = page.locator('.toast-container');
    const dock = page.locator('.winter-bottom__dock');
    await expect(dock).toBeVisible();
    expect(boxesOverlap(await requireBox(stack), await requireBox(dock)), 'toast stack covers the bottom dock').toBe(false);
    const newest = await requireBox(page.locator('.toast', { hasText: 'Created window' }).last());
    const stackBox = await requireBox(stack);
    expect(newest.y >= stackBox.y && newest.y + newest.height <= stackBox.y + stackBox.height, 'newest toast is clipped out of the stack').toBe(true);
  });
});
