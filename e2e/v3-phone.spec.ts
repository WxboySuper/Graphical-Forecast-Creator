/**
 * Release checks in phone emulation (phone viewport, touch, mobile user agent).
 * Signed-in pages use the development-only local test account, so no keys or real accounts are needed.
 */
import { expect, test, devices, type Locator, type Page } from '@playwright/test';
import { installLandmaskSliverObservers } from './helpers/landmaskSliverMap';
import { prepareAppState } from './testSetup';

const { defaultBrowserType: _unused, ...phone } = devices['Pixel 7'];
test.use(phone);

/** Each route with text or a control that only its finished page shows. */
const ROUTES: Record<string, (page: Page) => Locator> = {
  '/': (page) => page.getByRole('heading', { name: /Continue your\s*forecast|forecast/i }).first(),
  '/forecast/severe': (page) => page.getByRole('button', { name: 'Draw polygons' }),
  '/forecast/winter': (page) => page.getByRole('heading', { name: 'Forecast snow and ice your way' }),
  '/forecast/severe?surface=discussion': (page) => page.getByRole('heading', { name: 'Forecast Discussion' }),
  '/verification': (page) => page.getByRole('heading', { name: 'Forecast Grade' }),
  '/monitor': (page) => page.getByRole('heading', { name: 'Monitor', exact: true }),
  '/pricing': (page) => page.getByRole('heading', { name: /Free to forecast/ }),
  '/account': (page) => page.getByRole('heading', { name: 'Account', exact: true }),
  '/cloud': (page) => page.getByRole('heading', { name: /saved cloud/ }),
  '/updates': (page) => page.getByRole('heading', { name: /What.s new/ }),
};

/** Opens a route and returns any uncaught page errors raised while it loaded. */
const openRoute = async (page: Page, route: string, tier: 'free' | 'premium'): Promise<string[]> => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const separator = route.includes('?') ? '&' : '?';
  await page.goto(`${route}${separator}localTestAccount=${tier}&localBetaBypass=true`);
  const base = route.split('?')[0];
  await expect((ROUTES[route] ?? ROUTES[base])(page)).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState('load');
  await page.waitForTimeout(500);
  return errors;
};

test.beforeEach(async ({ page }) => {
  await prepareAppState(page);
});

for (const tier of ['free', 'premium'] as const) {
  for (const route of Object.keys(ROUTES)) {
    test(`${tier}: ${route} loads and fits the phone screen`, async ({ page }, testInfo) => {
      const errors = await openRoute(page, route, tier);
      await page.screenshot({ path: testInfo.outputPath('phone.png') });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(errors, 'uncaught page errors').toEqual([]);
      expect(overflow, 'sideways scroll in pixels').toBeLessThanOrEqual(1);
    });
  }
}

/** Counts polygons the map is actually showing, not what is in storage. */
/* eslint-disable @typescript-eslint/no-explicit-any -- OpenLayers objects read inside the browser */
const shownPolygons = (page: Page): Promise<number> => page.evaluate(() => {
  const find = (window as any).__gfcE2eFindForecastMap;
  const map = find && find();
  if (!map) return -1;
  const sources: any[] = map.getLayers().getArray().map((layer: any) => Object(layer.getSource && layer.getSource()));
  const features: any[] = sources.filter((source) => source.getFeatures).flatMap((source) => source.getFeatures());
  return features.filter((feature) => /Polygon$/.test(feature.getGeometry().getType())).length;
});

for (const tier of ['free', 'premium'] as const) {
  test(`${tier}: draw a risk area by touch and keep it after reload`, async ({ page }) => {
    await installLandmaskSliverObservers(page);
    const errors = await openRoute(page, '/forecast/severe', tier);
    await expect.poll(() => shownPolygons(page)).toBeGreaterThanOrEqual(0);
    await page.waitForTimeout(1_500);
    const before = await shownPolygons(page);
    await page.getByRole('button', { name: 'Draw polygons' }).tap();
    const box = (await page.locator('.ol-viewport').first().boundingBox())!;
    const at = (x: number, y: number) => page.touchscreen.tap(box.x + box.width * x, box.y + box.height * y);
    for (const [x, y] of [[0.35, 0.45], [0.65, 0.45], [0.65, 0.65], [0.35, 0.65]]) {
      await at(x, y);
      await page.waitForTimeout(400);
    }
    await at(0.35, 0.45);
    await expect.poll(() => shownPolygons(page), { timeout: 15_000 }).toBeGreaterThan(before);
    const drawn = await shownPolygons(page);
    // Autosave is delayed; wait for it before reloading.
    await expect.poll(() => page.evaluate(() => Object.values(localStorage).some((value) => String(value).includes('"Polygon"'))), { timeout: 15_000 }).toBe(true);
    await page.reload();
    await expect(page.locator('.ol-viewport').first()).toBeVisible();
    await expect.poll(() => shownPolygons(page), { timeout: 15_000 }).toBe(drawn);
    expect(errors, 'uncaught page errors').toEqual([]);
  });
}
