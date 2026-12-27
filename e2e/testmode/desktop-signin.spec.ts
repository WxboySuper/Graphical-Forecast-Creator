import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';
import { chromium, expect, test, type Page } from '@playwright/test';
import { signInDesktop } from './desktop-fixtures';
import { readEntitlement, signOut, testEnv } from './fixtures';

const accounts = parseEnv(readFileSync(process.env.GFC_TEST_ACCOUNTS_FILE!, 'utf8'));
const account = (tier: 'FREE' | 'PREMIUM') => ({
  email: accounts[`${tier}_EMAIL`]!, password: accounts[`${tier}_PASSWORD`]!, id: '',
});

test('desktop free and premium sign-in, persistence, cloud save lifecycle, and sign-out', async () => {
  if (!testEnv.ready) {
    test.skip(true, testEnv.reason);
    return;
  }
  const origin = testEnv.origin;
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9340');
  const context = browser.contexts()[0];
  if (!context) throw new Error('Electron exposed no browser context over CDP.');
  const page = context.pages()[0] ?? await context.newPage();
  await test.step('free sign-in', async () => {
    await signInDesktop(page, account('FREE'));
    await expect(page.getByTestId('desktop-sign-in-panel')).toHaveCount(0);
    await signOut(page);
  });
  await test.step('premium sign-in', async () => {
    await signInDesktop(page, account('PREMIUM'));
    await expect(page.getByTestId('desktop-sign-in-panel')).toHaveCount(0);
  });
  await test.step('premium save, load, and delete', async () => {
    // Save clicked before the plan has loaded leaves a stale "Subscribe" message, so give it time.
    await page.goto(`${origin}/forecast/severe`);
    await page.waitForTimeout(8_000);
    await page.getByRole('tab', { name: /^Tools$/ }).click();
    await page.getByRole('button', { name: 'Save forecast to cloud' }).click();
    const dialog = page.getByRole('dialog');
    const entitlement = await readEntitlement(page);
    console.info('SERVER ENTITLEMENT', JSON.stringify(entitlement, (key, value) => /id|email|customer/i.test(key) ? undefined : value));
    console.info('UI ALERTS', await dialog.getByRole('alert').allInnerTexts());
    await expect(dialog.getByRole('alert')).toHaveCount(0, { timeout: 60_000 });
    const label = `desktop e2e ${Date.now()}`;
    await dialog.getByLabel('Cycle name').fill(label);
    await dialog.getByRole('button', { name: 'Save to Cloud' }).click();
    await page.goto(`${origin}/cloud`);
    const card = page.locator('.cloud-cycle-card').filter({ has: page.getByRole('heading', { name: label, exact: true }) });
    await expect(card).toBeVisible({ timeout: 60_000 });
    await card.getByRole('button', { name: 'Load' }).click();
    await expect(page).toHaveURL(/\/forecast/);
    await page.goto(`${origin}/cloud`);
    await card.getByRole('button', { name: 'Delete' }).click();
    await card.locator('.cloud-cycle-delete-prompt').getByRole('button', { name: 'Delete' }).click();
    await expect(card).toHaveCount(0);
  });
  await test.step('sign-out', async () => {
    await signOut(page);
    // Signing out lands on the home page, so go back to the account page before checking the panel.
    await page.waitForURL(`${origin}/`);
    await page.goto(`${origin}/account`);
    await expect(page.getByTestId('desktop-sign-in-panel')).toBeVisible();
  });
  await browser.close();
});
