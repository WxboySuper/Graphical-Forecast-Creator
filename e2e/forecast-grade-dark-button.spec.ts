/**
 * The Forecast Grade "Grade forecast" CTA must keep its own amber primary style in
 * dark mode. The global `.dark-mode button:not(...)` rule has higher specificity and
 * previously replaced the amber background with the generic dark slate button color.
 */
import { expect, test } from '@playwright/test';
import path from 'node:path';
import { prepareAppState } from './testSetup';

const PACKAGE_PATH = path.join(__dirname, 'fixtures', 'forecast-grade-minimal-package.json');

test.beforeEach(async ({ page }) => {
  await prepareAppState(page);
});

const gradeButtonBackground = async (page: import('@playwright/test').Page): Promise<string> =>
  page.getByRole('button', { name: 'Grade forecast', exact: true }).evaluate(
    (element) => getComputedStyle(element).backgroundColor
  );

test('Grade forecast button keeps its amber primary background in dark mode', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('darkMode', 'true'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/verification?localBetaBypass=1');
  await page.locator('input[type="file"]').first().setInputFiles(PACKAGE_PATH);

  await expect(page.locator('html')).toHaveClass(/dark-mode/);
  await expect(page.getByRole('button', { name: 'Grade forecast', exact: true })).toBeVisible();
  await expect.poll(() => gradeButtonBackground(page)).toBe('rgb(251, 191, 36)');
});

test('Grade forecast button keeps its light-mode primary background', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('darkMode', 'false'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/verification?localBetaBypass=1');
  await page.locator('input[type="file"]').first().setInputFiles(PACKAGE_PATH);

  await expect(page.locator('html')).not.toHaveClass(/dark-mode/);
  await expect(page.getByRole('button', { name: 'Grade forecast', exact: true })).toBeVisible();
  await expect.poll(() => gradeButtonBackground(page)).toBe('rgb(180, 83, 9)');
});
