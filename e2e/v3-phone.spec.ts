/**
 * Release checks in phone emulation (phone viewport, touch, mobile user agent).
 * Signed-in pages use the development-only local test account, so no keys or real accounts are needed.
 */
import { expect, test, devices, type Page } from '@playwright/test';
import { prepareAppState } from './testSetup';

const { defaultBrowserType: _unused, ...phone } = devices['Pixel 7'];
test.use(phone);

const ROUTES = [
  '/', '/forecast/severe', '/forecast/winter', '/forecast/severe?surface=discussion',
  '/verification', '/monitor', '/pricing', '/account', '/cloud', '/updates',
];

/** Opens a route and returns any uncaught page errors raised while it loaded. */
const openRoute = async (page: Page, route: string, tier: 'free' | 'premium'): Promise<string[]> => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const separator = route.includes('?') ? '&' : '?';
  await page.goto(`${route}${separator}localTestAccount=${tier}&localBetaBypass=true`);
  await expect(page.locator('#root, #app-root, main, h1, h2').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1_500);
  return errors;
};

test.beforeEach(async ({ page }) => {
  await prepareAppState(page);
});

for (const tier of ['free', 'premium'] as const) {
  for (const route of ROUTES) {
    test(`${tier}: ${route} loads and fits the phone screen`, async ({ page }, testInfo) => {
      const errors = await openRoute(page, route, tier);
      await page.screenshot({ path: testInfo.outputPath('phone.png') });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(errors, 'uncaught page errors').toEqual([]);
      expect(overflow, 'sideways scroll in pixels').toBeLessThanOrEqual(1);
    });
  }
}

/** Counts drawn polygons held in any locally autosaved forecast. */
const savedPolygons = (page: Page): Promise<number> => page.evaluate(() => Object.keys(localStorage)
  .map((key) => localStorage.getItem(key) ?? '')
  .reduce((total, value) => total + (value.match(/"Polygon"/g)?.length ?? 0), 0));

for (const tier of ['free', 'premium'] as const) {
  test(`${tier}: draw a risk area by touch and keep it after reload`, async ({ page }) => {
    const errors = await openRoute(page, '/forecast/severe', tier);
    expect(await savedPolygons(page), 'nothing drawn yet').toBe(0);
    await page.getByRole('button', { name: 'Draw polygons' }).tap();
    const box = (await page.locator('.ol-viewport').first().boundingBox())!;
    const at = (x: number, y: number) => page.touchscreen.tap(box.x + box.width * x, box.y + box.height * y);
    for (const [x, y] of [[0.35, 0.45], [0.65, 0.45], [0.65, 0.65], [0.35, 0.65]]) {
      await at(x, y);
      await page.waitForTimeout(400);
    }
    await at(0.35, 0.45);
    await expect.poll(() => savedPolygons(page), { timeout: 15_000 }).toBeGreaterThan(0);
    await page.reload();
    await expect(page.locator('.ol-viewport').first()).toBeVisible();
    await expect.poll(() => savedPolygons(page)).toBeGreaterThan(0);
    expect(errors, 'uncaught page errors').toEqual([]);
  });
}
