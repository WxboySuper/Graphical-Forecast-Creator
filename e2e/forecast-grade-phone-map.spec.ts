/**
 * Forecast Grade map at phone and narrow widths. The map pane must give the
 * OpenLayers viewport a real height, or the basemap and overlays are not drawn.
 */
import { expect, test } from '@playwright/test';
import path from 'node:path';

const PACKAGE_PATH = path.join(__dirname, 'fixtures', 'forecast-grade-minimal-package.json');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gfc-local-beta-bypass', 'true');
    localStorage.setItem('gfc-tos-accepted', '4');
    localStorage.setItem('gfc-privacy-policy-accepted', '4');
    localStorage.setItem('gfc-telemetry-consent', 'denied');
  });
});

for (const width of [390, 600, 700]) {
  test(`Forecast Grade map viewport has height after a package loads at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/verification?localBetaBypass=1');
    await page.locator('input[type="file"]').first().setInputFiles(PACKAGE_PATH);

    const viewport = page.locator('.fg-map-canvas .ol-viewport');
    await expect(viewport).toHaveCount(1);
    await expect
      .poll(async () => (await viewport.boundingBox())?.height ?? 0, { timeout: 10_000 })
      .toBeGreaterThan(0);
  });
}
