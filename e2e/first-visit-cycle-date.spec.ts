import { test, expect } from '@playwright/test';
import { prepareAppState } from './testSetup';

test.describe('First-visit cycle date', () => {
  test.beforeEach(async ({ page }) => {
    await prepareAppState(page);
  });

  test('dates the first Severe workspace visit with the local day', async ({ page }) => {
    await page.clock.install();
    await page.clock.setFixedTime(new Date(2026, 11, 15, 12, 0, 0));
    await page.goto('/forecast/severe');

    await expect(page.getByText('Dec 15 Cycle', { exact: true })).toBeVisible();
    await expect(page.getByText('Jan 1 Cycle', { exact: true })).toHaveCount(0);
  });
});
