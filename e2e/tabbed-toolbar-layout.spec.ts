import { test, expect, type Page } from '@playwright/test';
import { prepareAppState } from './testSetup';
import {
  collectToolbarLayoutViolations,
  gatherToolbarLayoutSnapshot,
  TOOLBAR_INTERACTIVE_CONTROL_SELECTOR,
} from './tabbedToolbarLayoutChecks';

const LAYOUT_TOLERANCE_PX = 1;

const FORECAST_URL = '/forecast/severe?localBetaBypass=true&forecastUi=tabbed_toolbar&localTestAccount=free';

const VIEWPORTS = [
  { width: 1100, height: 800, label: '1100x800' },
  { width: 1300, height: 800, label: '1300x800' },
  { width: 1024, height: 800, label: '1024x800' },
  { width: 1280, height: 800, label: '1280x800' },
  { width: 1440, height: 900, label: '1440x900' },
] as const;

const mockAutoTstmCapabilities = async (page: Page) => {
  await page.route('**/api/capabilities/status', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        capabilities: {
          TSTM_GENERATION_ENABLED: {
            available: true,
            reason: 'available',
          },
        },
      }),
    });
  });
};

const openTabbedForecast = async (page: Page, viewport: { width: number; height: number }) => {
  await page.setViewportSize(viewport);
  await prepareAppState(page);
  await mockAutoTstmCapabilities(page);
  await page.goto(FORECAST_URL);
  await expect(page.locator('.map-container')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.tabbed-integrated-toolbar')).toBeVisible();
};

const assertActiveTabToolbarLayout = async (
  page: Page,
  options: { requireDaysRowFits?: boolean },
) => {
  const result = await page.evaluate(gatherToolbarLayoutSnapshot, {
    interactiveSelector: TOOLBAR_INTERACTIVE_CONTROL_SELECTOR,
  });
  if (!result.ok) {
    expect([result.violation]).toEqual([]);
    return;
  }

  const violations = collectToolbarLayoutViolations(result.snapshot, {
    tolerance: LAYOUT_TOLERANCE_PX,
    requireDaysRowFits: options.requireDaysRowFits ?? false,
  });

  expect(violations, violations.map((violation) => `${violation.kind}: ${violation.detail}`).join('; ')).toEqual([]);
};

const tabScenarios = [
  {
    name: 'Draw Severe',
    activate: async (page: Page) => {
      await page.getByRole('tab', { name: 'Draw', exact: true }).click();
      const severeRadio = page.getByRole('radio', { name: 'Severe', exact: true });
      if (await severeRadio.isVisible().catch(() => false)) {
        await severeRadio.click();
      }
      await expect(page.locator('.tabbed-integrated-toolbar__type-button').first()).toBeVisible();
    },
    requireDaysRowFits: false,
  },
  {
    name: 'Draw Custom',
    activate: async (page: Page) => {
      await page.goto('/forecast/custom?localBetaBypass=true&forecastUi=tabbed_toolbar&localTestAccount=free');
      await page.getByRole('tab', { name: 'Draw', exact: true }).click();
      await expect(page.getByTestId('custom-draw-panel')).toBeVisible();
    },
    requireDaysRowFits: false,
  },
  {
    name: 'Days',
    activate: async (page: Page) => {
      await page.getByRole('tab', { name: 'Days', exact: true }).click();
    },
    requireDaysRowFits: true,
  },
  {
    name: 'Layers',
    activate: async (page: Page) => {
      await page.getByRole('tab', { name: 'Layers', exact: true }).click();
    },
    requireDaysRowFits: false,
  },
  {
    name: 'Tools',
    activate: async (page: Page) => {
      await page.getByRole('tab', { name: 'Tools', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Auto-TSTM' })).toBeVisible({ timeout: 10_000 });
    },
    requireDaysRowFits: false,
  },
] as const;

for (const viewport of VIEWPORTS) {
  test.describe(`tabbed toolbar layout @ ${viewport.label}`, () => {
    test.beforeEach(async ({ page }) => {
      await openTabbedForecast(page, viewport);
    });

    for (const scenario of tabScenarios) {
      test(`${scenario.name} tab keeps labels and controls within bounds`, async ({ page }) => {
        await scenario.activate(page);
        await assertActiveTabToolbarLayout(page, {
          requireDaysRowFits: scenario.requireDaysRowFits && viewport.width >= 1280,
        });
      });
    }
  });
}

test('Severe workspace fits 1440x900 without page vertical scroll or Draw/Layers horizontal scroll', async ({ page }) => {
  await openTabbedForecast(page, { width: 1440, height: 900 });

  const pageOverflow = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    clientHeight: document.documentElement.clientHeight,
  }));
  expect(pageOverflow.scrollHeight).toBeLessThanOrEqual(pageOverflow.clientHeight);

  for (const tabName of ['Draw', 'Days', 'Layers'] as const) {
    await page.getByRole('tab', { name: tabName, exact: true }).click();
    const rowMetrics = await page.evaluate(() => {
      const row = document.querySelector(
        '.tabbed-integrated-toolbar__panel[data-state="active"] .tabbed-integrated-toolbar__row',
      ) as HTMLElement | null;
      return row ? { scrollWidth: row.scrollWidth, clientWidth: row.clientWidth } : null;
    });
    if (!rowMetrics) {
      throw new Error(`Expected active toolbar row metrics on ${tabName} tab.`);
    }
    expect(rowMetrics.scrollWidth).toBeLessThanOrEqual(rowMetrics.clientWidth + LAYOUT_TOLERANCE_PX);
  }
});

for (const width of [1100, 1300, 1440] as const) {
  test(`Severe drawing toolbar fits at ${width}px and keeps every control visible`, async ({ page }) => {
    await openTabbedForecast(page, { width, height: 900 });
    await page.getByRole('tab', { name: 'Draw', exact: true }).click();
    const row = page.locator('.tabbed-integrated-toolbar__panel[data-state="active"] .tabbed-integrated-toolbar__row');
    await expect(row).toBeVisible();
    const metrics = await row.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      controls: Array.from(element.querySelectorAll('button')).filter((button) => {
        const style = getComputedStyle(button);
        return style.display !== 'none' && style.visibility !== 'hidden';
      }).map((button) => ({
        name: button.getAttribute('aria-label') || button.textContent?.trim() || 'unnamed',
        right: button.getBoundingClientRect().right,
      })),
    }));
    if (width >= 1300) {
      expect(metrics.scrollWidth, `${width}px drawing row overflows`).toBeLessThanOrEqual(metrics.clientWidth + LAYOUT_TOLERANCE_PX);
      expect(metrics.controls.every((control) => control.right <= width + LAYOUT_TOLERANCE_PX), JSON.stringify(metrics.controls)).toBe(true);
    }
    await page.screenshot({ path: `test-results/severe-toolbar-${width}.png`, fullPage: false });
  });
}

for (const width of [1100, 1300, 1440] as const) {
  for (const tabName of ['Draw', 'Days', 'Layers', 'Tools'] as const) {
    test(`${tabName} tab has no horizontal scrollbar at ${width}px`, async ({ page }) => {
      await openTabbedForecast(page, { width, height: 900 });
      await page.getByRole('tab', { name: tabName, exact: true }).click();
      const row = page.locator('.tabbed-integrated-toolbar__panel[data-state="active"] .tabbed-integrated-toolbar__row');
      await expect(row).toBeVisible();
      const metrics = await row.evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        controls: Array.from(element.querySelectorAll([
          'button', 'input', 'select', 'textarea', '[role="button"]',
          '.tabbed-integrated-toolbar__stat-pill', '.tabbed-integrated-toolbar__day-button',
          '.tabbed-integrated-toolbar__type-button', '.tabbed-integrated-toolbar__probability-button',
          '.tabbed-integrated-toolbar__map-button', '.tabbed-integrated-toolbar__ghost-layer-button',
          '.tabbed-integrated-toolbar__action-tile', '.custom-product-toggle__button',
        ].join(','))).filter((control) => {
          const style = getComputedStyle(control);
          const rect = control.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && rect.width * rect.height > 0;
        }).map((button) => ({
          name: button.getAttribute('aria-label') || button.textContent?.trim() || 'unnamed',
          left: button.getBoundingClientRect().left,
          right: button.getBoundingClientRect().right,
        })),
      }));
      await page.screenshot({ path: `test-results/severe-${tabName.toLowerCase()}-${width}.png`, fullPage: false });
      expect(metrics.controls.length, `${tabName} at ${width}px lost controls`).toBeGreaterThan(0);
      expect(metrics.controls.every((control) => control.left >= -LAYOUT_TOLERANCE_PX
        && control.right <= width + LAYOUT_TOLERANCE_PX), `${tabName} at ${width}px: ${JSON.stringify(metrics.controls)}`).toBe(true);
      if (width >= 1300) {
        expect(metrics.scrollWidth, `${tabName} at ${width}px: ${JSON.stringify(metrics)}`).toBeLessThanOrEqual(metrics.clientWidth + LAYOUT_TOLERANCE_PX);
      }
    });
  }
}

test('Days panel keeps all eight day buttons and the next-day arrow inside a 390px phone viewport', async ({ page }) => {
  const phoneViewport = { width: 390, height: 844 };
  await openTabbedForecast(page, phoneViewport);
  await page.getByRole('tab', { name: 'Days', exact: true }).click();
  // Toasts sit over the toolbar for a few seconds and would fail the hit test below.
  await page.addStyleTag({ content: '.toast { display: none !important; }' });

  const isInsideViewport = (box: { x: number; width: number } | null) => (
    box !== null && box.x >= -LAYOUT_TOLERANCE_PX && box.x + box.width <= phoneViewport.width + LAYOUT_TOLERANCE_PX
  );

  const outOfViewport: string[] = [];
  for (let day = 1; day <= 8; day += 1) {
    const button = page.locator(`.tabbed-integrated-toolbar__panel[data-state="active"] button[data-day="${day}"]`);
    const box = await button.boundingBox();
    // A clipping parent can hide part of a button whose box is still in the viewport.
    const uncovered = await button.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const y = rect.top + rect.height / 2;
      return [rect.left + 2, rect.right - 2].every((x) => element.contains(document.elementFromPoint(x, y)));
    });
    if (!isInsideViewport(box) || !uncovered) {
      outOfViewport.push(`day ${day}: ${JSON.stringify(box)}`);
    }
  }

  const nextBox = await page.getByRole('button', { name: 'Next day' }).boundingBox();
  if (!isInsideViewport(nextBox)) {
    outOfViewport.push(`Next day arrow: ${JSON.stringify(nextBox)}`);
  }

  expect(outOfViewport, outOfViewport.join('; ')).toEqual([]);
});
