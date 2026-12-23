/** Opens the Auto-TSTM preview from the Tools tab, fetches cached guidance for the active day, and closes it on Cancel. */
import { test, expect } from '@playwright/test';

const bypassLocalBeta = async (page: import('@playwright/test').Page) => {
  await page.addInitScript(() => {
    localStorage.setItem('gfc-local-beta-bypass', 'true');
    localStorage.setItem('gfc-telemetry-consent', 'denied');
  });
};

const acceptAgreementsIfPresent = async (page: import('@playwright/test').Page) => {
  for (let i = 0; i < 2; i += 1) {
    const agreementCheckbox = page.getByRole('checkbox', { name: /I have read and agree/i });
    if (!(await agreementCheckbox.isVisible().catch(() => false))) break;

    await agreementCheckbox.check();
    await page.getByRole('button', { name: /Accept & Continue/i }).click();
  }
};

const cachedGuidance = {
  features: [{
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
    },
    properties: { probability: 'TSTM' },
  }],
  run: '2026-06-15T12:00:00Z',
  domain: 'conus',
  forecastHours: [24],
  effectiveStart: '2026-06-15T12:00:00Z',
  effectiveEnd: '2026-06-16T12:00:00Z',
  warnings: [],
  thresholds: { calibratedThunderCoreProbability: 0.3, calibratedThunderSupportProbability: 0.1 },
  sources: {},
  generatedAt: '2026-06-15T14:30:00Z',
};

// Auto-TSTM is enabled on beta. The client kill switch is off, so the Tools
// entry point stays enabled when capabilities report it available, and
// opening the panel fetches /api/tstm/latest for the active day.
test.describe('Auto-TSTM enabled', () => {
  test.beforeEach(async ({ page }) => {
    await bypassLocalBeta(page);
    // These tests measure the toolbar, so keep a live site-wide alert banner from shifting the layout.
    await page.route('**/alert-banner.json', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: false, message: '', type: 'info', dismissible: true }) });
    });
    await page.route('**/api/capabilities/status', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ capabilities: { TSTM_GENERATION_ENABLED: { available: true, reason: 'available' } } }),
      });
    });
  });

  test('shows the entry point enabled, fetches day 1 guidance, and previews it', async ({ page }) => {
    const requestedUrls: string[] = [];
    await page.route('**/api/tstm/**', async (route) => {
      requestedUrls.push(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(cachedGuidance),
      });
    });

    await page.goto('/forecast?localBetaBypass=true');
    await acceptAgreementsIfPresent(page);
    await expect(page.locator('.map-container')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('auto-tstm-disabled-banner')).toHaveCount(0);

    await page.getByRole('tab', { name: 'Tools' }).click();
    await expect(page.getByRole('button', { name: 'Auto-TSTM' })).toBeEnabled();
    await page.getByRole('button', { name: 'Auto-TSTM' }).click();

    await expect(page.getByRole('dialog')).toContainText('Auto-TSTM Preview');
    await expect(page.getByText('Polygons')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Apply TSTM' })).toBeEnabled();

    expect(requestedUrls).toHaveLength(1);
    expect(requestedUrls[0]).toContain('/api/tstm/latest?day=1&period=full');

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('keeps the toolbar visible on a short phone viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 600 });
    await page.goto('/forecast?localBetaBypass=true');
    await acceptAgreementsIfPresent(page);
    const toolbar = page.locator('.tabbed-integrated-toolbar');
    await expect(toolbar).toBeVisible();
    const bounds = await toolbar.boundingBox();
    if (!bounds) {
      throw new Error('The forecast toolbar should have visible bounds on a short phone viewport.');
    }
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(601);
    await page.getByRole('tab', { name: 'Tools' }).click();
    await expect(page.getByRole('button', { name: 'Auto-TSTM' })).toBeEnabled();
  });

  test('keeps the toolbar visible with an alert banner on a short phone viewport', async ({ page }) => {
    await page.route('**/alert-banner.json', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ enabled: true, message: 'A site-wide alert for the layout regression check.', type: 'info', dismissible: true }),
      });
    });
    await page.setViewportSize({ width: 375, height: 600 });
    await page.goto('/forecast?localBetaBypass=true');
    await acceptAgreementsIfPresent(page);
    await expect(page.locator('.alert-banner')).toContainText('A site-wide alert');

    const toolbar = page.locator('.tabbed-integrated-toolbar');
    await expect(toolbar).toBeVisible();
    const bounds = await toolbar.boundingBox();
    if (!bounds) throw new Error('The forecast toolbar should have visible bounds with an alert banner on a short phone viewport.');
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(601);
  });
});
