import { test, expect, type Locator } from '@playwright/test';
import { prepareAppState } from './testSetup';

const WINTER_SIDEBAR_URL = '/forecast/winter?localBetaBypass=true&winterLayout=sidebar';
const WINTER_BOTTOM_URL = '/forecast/winter?localBetaBypass=true&winterLayout=bottom';
const PHONE_VIEWPORT = { width: 390, height: 844 } as const;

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

test.describe('Winter phone layout', () => {
  test('the sidebar/bottom switch does not cover the intro card at 390px', async ({ page }) => {
    await page.setViewportSize(PHONE_VIEWPORT);
    await prepareAppState(page);
    await page.goto(WINTER_SIDEBAR_URL);

    const heading = page.getByRole('heading', { name: 'Forecast snow and ice your way' });
    const introBody = page.getByText('Winter is a canvas for your own snow and ice calls.');
    const layoutSwitch = page.getByRole('group', { name: 'Winter layout' });

    await expect(heading).toBeVisible({ timeout: 15_000 });
    await expect(layoutSwitch).toBeVisible();

    const switchBox = await requireBox(layoutSwitch);
    expect(boxesOverlap(await requireBox(heading), switchBox), 'heading is covered by the layout switch').toBe(false);
    expect(boxesOverlap(await requireBox(introBody), switchBox), 'intro text is covered by the layout switch').toBe(false);
  });

  test('the intro card does not cover the phone map toolbar at 390px', async ({ page }) => {
    await page.setViewportSize(PHONE_VIEWPORT);
    await prepareAppState(page);
    await page.goto(WINTER_SIDEBAR_URL);

    const heading = page.getByRole('heading', { name: 'Forecast snow and ice your way' });
    await expect(heading).toBeVisible({ timeout: 15_000 });

    const card = page.locator('.winter-empty-card');
    const toolbar = page.locator('.winter-toolbar');
    await expect(toolbar).toBeVisible();

    expect(boxesOverlap(await requireBox(card), await requireBox(toolbar)), 'intro card is covered by the map toolbar').toBe(false);
  });

  test('the intro card does not cover the phone map toolbar in the bottom layout at 390px', async ({ page }) => {
    await page.setViewportSize(PHONE_VIEWPORT);
    await prepareAppState(page);
    await page.goto(WINTER_BOTTOM_URL);

    const heading = page.getByRole('heading', { name: 'Forecast snow and ice your way' });
    await expect(heading).toBeVisible({ timeout: 15_000 });

    const card = page.locator('.winter-empty-card');
    const toolbar = page.locator('.winter-toolbar');
    await expect(toolbar).toBeVisible();

    expect(boxesOverlap(await requireBox(card), await requireBox(toolbar)), 'intro card is covered by the map toolbar').toBe(false);
  });
});

test.describe('Winter tablet layout', () => {
  for (const width of [641, 800, 900]) {
    test(`the intro card does not cover the map toolbar at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 600 });
      await prepareAppState(page);
      await page.goto(WINTER_SIDEBAR_URL);

      await expect(page.getByRole('heading', { name: 'Forecast snow and ice your way' })).toBeVisible({ timeout: 15_000 });
      const toolbar = page.locator('.winter-toolbar');
      await expect(toolbar).toBeVisible();

      const card = page.locator('.winter-empty-card');
      expect(boxesOverlap(await requireBox(card), await requireBox(toolbar)), 'intro card is covered by the map toolbar').toBe(false);
    });
  }
});

test.describe('Winter tablet bottom layout', () => {
  for (const width of [641, 800, 900]) {
    test(`the intro card does not cover the map toolbar in the bottom layout at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 600 });
      await prepareAppState(page);
      await page.goto(WINTER_BOTTOM_URL);

      await expect(page.getByRole('heading', { name: 'Forecast snow and ice your way' })).toBeVisible({ timeout: 15_000 });
      const toolbar = page.locator('.winter-toolbar');
      await expect(toolbar).toBeVisible();

      const card = page.locator('.winter-empty-card');
      expect(boxesOverlap(await requireBox(card), await requireBox(toolbar)), 'intro card is covered by the map toolbar').toBe(false);
    });
  }
});
