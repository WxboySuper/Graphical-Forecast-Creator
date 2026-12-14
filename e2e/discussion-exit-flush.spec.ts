/**
 * E2E contract for discussion text typed just before the page goes away.
 */
import { test, expect, type Page } from '@playwright/test';
import { navigateToDiscussion, prepareAppState } from './testSetup';

const text = 'Typed just before reloading.';

/** Starts a severe workflow and opens its discussion editor. */
const openDiscussion = async (page: Page) => {
  await page.route('**/api/local/profile', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ uid: 'e2e-user', email: 'e2e@example.test', displayName: 'E2E Forecaster' }),
  }));
  await page.goto('/?localTestAccount=premium');
  await page.getByRole('button', { name: 'Full Outlook' }).first().click();
  await page.getByRole('button', { name: 'Start Workflow', exact: true }).click();
  await expect(page).toHaveURL('/forecast/severe');
  await navigateToDiscussion(page);
  await expect(page.getByRole('combobox', { name: 'Discussion scope' })).toBeVisible();
};

test.describe('Discussion exit flush', () => {
  test.beforeEach(async ({ page }) => {
    await prepareAppState(page);
  });

  test('keeps text typed just before a reload', async ({ page }) => {
    await page.clock.install();
    await openDiscussion(page);
    const editor = page.locator('textarea.diy-textarea');
    // Frozen timers leave the exit flush as the only way the text can be saved.
    await page.clock.pauseAt(Date.now() + 60_000);
    await editor.fill(text);
    await expect(page.getByText('Unsaved', { exact: true })).toBeVisible();

    // The workflow leaves the forecast unsaved, so the browser asks before reloading.
    page.on('dialog', (dialog) => dialog.accept());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.clock.resume();

    await expect(editor).toHaveValue(text, { timeout: 20_000 });
  });
});
