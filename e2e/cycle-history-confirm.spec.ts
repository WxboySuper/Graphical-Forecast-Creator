import { test, expect } from '@playwright/test';
import { prepareAppState } from './testSetup';

test.describe('Cycle history confirmations', () => {
  test.beforeEach(async ({ page }) => {
    await prepareAppState(page);
  });

  test('clicking cancel and confirm in the stacked confirm dialog works', async ({ page }) => {
    await page.goto('/forecast');
    await page.getByRole('tab', { name: /^Tools$/i }).click();
    await page.getByRole('button', { name: /History/i }).first().click();

    await page.getByRole('button', { name: /Save Current Cycle/i }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Saved Cycles (1)' })).toBeVisible();

    await page.getByRole('button', { name: 'Load', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Load Cycle' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Load Cycle' })).toBeHidden();

    await page.getByTitle('Delete this cycle').click();
    await expect(page.getByRole('heading', { name: 'Delete Cycle' })).toBeVisible();
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Delete Cycle' })).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Saved Cycles (0)' })).toBeVisible();
  });
});
