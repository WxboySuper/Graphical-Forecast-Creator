/**
 * E2E contract for discussion.spec.
 *
 * This file defines browser-level checks for the discussion.spec workflow and its user-visible behavior.
 */
import { test, expect } from '@playwright/test';
import { navigateToDiscussion, prepareAppState } from './testSetup';

test.describe('Discussion workflow', () => {
  test.beforeEach(async ({ page }) => {
    await prepareAppState(page);
  });

  test('opens the in-workspace discussion on a portrait phone through the legacy route', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/discussion');

    await expect(page.getByRole('heading', { name: 'Forecast Discussion' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();

    const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(hasHorizontalOverflow).toBe(false);
  });

  test('preserves drafts while switching scopes and supports combining outlooks', async ({ page }) => {
    await page.route('**/api/local/profile', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ uid: 'e2e-user', email: 'e2e@example.test', displayName: 'E2E Forecaster' }),
      });
    });
    await page.goto('/?localTestAccount=premium');
    await page.getByRole('button', { name: 'Full Outlook' }).first().click();
    const startWorkflow = page.getByRole('button', { name: 'Start Workflow', exact: true });
    await expect(startWorkflow).toBeVisible();
    await startWorkflow.click();
    await expect(page).toHaveURL('/forecast/severe');

    await navigateToDiscussion(page);
    await expect(page).toHaveURL(/\/forecast\/severe\?.*surface=discussion/);
    const scope = page.getByRole('combobox', { name: 'Discussion scope' });
    const editor = page.locator('textarea.diy-textarea');
    await expect(scope).toBeVisible();
    await editor.fill('Day one draft survives scope changes.');

    await scope.selectOption('day2');
    await expect(editor).toHaveValue('');
    await editor.fill('Day two draft.');
    await scope.selectOption('day1');
    await expect(editor).toHaveValue('Day one draft survives scope changes.');

    await page.getByText('Combine scopes').click();
    const checkboxes = page.locator('.discussion-scope-checkboxes input[type="checkbox"]');
    await checkboxes.nth(0).check();
    await checkboxes.nth(1).check();
    await page.getByRole('button', { name: 'Combine selected' }).click();
    await expect(scope.locator('option')).toHaveCount(3);
  });

  test('shows a restored severe draft after navigating from Custom Discussion', async ({ page }) => {
    const draft = {
      mode: 'diy',
      validStart: '2026-12-15T00:00',
      validEnd: '2026-12-16T00:00',
      forecasterName: 'E2E Forecaster',
      diyContent: 'Restored severe draft.',
      lastModified: '2026-12-15T00:00:00.000Z',
    };
    await page.addInitScript((seededDraft) => {
      if (sessionStorage.getItem('gfc-draft-restore-seeded') === 'true') return;
      localStorage.setItem('forecastData', JSON.stringify({
        schemaVersion: 1,
        workspaceId: 'severe',
        forecast: {
          version: '1.0.0',
          type: 'forecast-cycle',
          timestamp: '2026-12-15T12:00:00.000Z',
          forecastCycle: { days: {}, currentDay: 1, cycleDate: '2026-12-15' },
          mapView: { center: [0, 0], zoom: 4 },
        },
        discussionDraftsByScope: { 'day-1': seededDraft },
      }));
      sessionStorage.setItem('gfc-draft-restore-seeded', 'true');
    }, draft);

    await page.goto('/forecast/custom?surface=discussion');
    await expect(page.getByRole('heading', { name: 'Forecast Discussion' })).toBeVisible();
    await page.evaluate(() => {
      window.history.pushState({}, '', '/forecast/severe?surface=discussion');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByPlaceholder(/Write your forecast discussion here/i)).toHaveValue('Restored severe draft.');
  });

  test('keeps a draft made before a scope switch after reloading', async ({ page }) => {
    await page.clock.install();
    await page.route('**/api/local/profile', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ uid: 'e2e-user', email: 'e2e@example.test', displayName: 'E2E Forecaster' }),
      });
    });
    await page.goto('/?localTestAccount=premium');
    await page.getByRole('button', { name: 'Full Outlook' }).first().click();
    await page.getByRole('button', { name: 'Start Workflow', exact: true }).click();
    await expect(page).toHaveURL('/forecast/severe');
    await navigateToDiscussion(page);

    const scope = page.getByRole('combobox', { name: 'Discussion scope' });
    const editor = page.locator('textarea.diy-textarea');
    await expect(scope).toBeVisible();
    // Frozen timers keep the draft unpublished when the scope changes and the page reloads.
    await page.clock.pauseAt(Date.now() + 60_000);
    await editor.fill('Draft before scope switch.');
    await scope.selectOption('day2');
    await expect(editor).toHaveValue('');
    await scope.selectOption('day1');
    await expect(editor).toHaveValue('Draft before scope switch.');

    page.on('dialog', (dialog) => dialog.accept());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.clock.resume();

    await expect(editor).toHaveValue('Draft before scope switch.', { timeout: 20_000 });
  });
});
