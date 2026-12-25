/**
 * Clerk sign-up and password sign-in, then cloud save, load and delete for free,
 * premium and lapsed accounts on the gfc-v3-test copy.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  api, cleanUp, ensureAccountRow, expectEntitlement, preparePage, signIn, signOut, signUp, skipReason,
  stripeApi, subscribeOnTestClock, testEnv,
} from './fixtures';

const created = { userIds: [] as string[], clockIds: [] as string[] };

test.skip(!testEnv.ready, skipReason);
test.beforeEach(async ({ page }) => {
  await preparePage(page);
  // Premium accounts get a survey popup at unpredictable moments; put it off whenever it covers the page.
  const notNow = page.getByRole('button', { name: 'Not now' });
  await page.addLocatorHandler(notNow, async () => notNow.click());
});
test.afterAll(async () => cleanUp(created));

const open = (page: Page, path: string) => page.goto(`${testEnv.ready ? testEnv.origin : ''}${path}`);

async function openSaveDialog(page: Page) {
  await page.getByRole('tab', { name: /^Tools$/ }).click();
  await page.getByRole('button', { name: 'Save forecast to cloud' }).click();
  return page.getByRole('dialog');
}

/** The dialog keeps the access message from when it opened, so reopen until the entitlement has loaded. */
async function openPremiumSaveDialog(page: Page) {
  const dialog = page.getByRole('dialog');
  await page.getByRole('tab', { name: /^Tools$/ }).click();
  await expect(async () => {
    await page.getByRole('button', { name: 'Save forecast to cloud' }).click();
    if (await dialog.getByRole('alert').isVisible()) {
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      throw new Error('premium has not loaded yet');
    }
  }).toPass({ timeout: 60_000 });
  return dialog;
}

const cloudList = async (page: Page) => {
  const response = await api(page, '/api/cloud-cycles');
  expect(response.status).toBe(200);
  return response.body;
};

test('free account: signs up, signs in with a password, and cannot save to the cloud', async ({ page }) => {
  const account = await signUp(page);
  created.userIds.push(account.id);
  await signOut(page);
  await signIn(page, account);
  await ensureAccountRow(page, account);
  expect((await api(page, '/api/user/entitlement')).body?.entitlement?.premiumActive ?? false).toBe(false);

  await open(page, '/forecast/severe');
  const dialog = await openSaveDialog(page);
  await expect(dialog.getByRole('alert')).toContainText('Subscribe to premium');
  await open(page, '/cloud');
  await expect(page.getByRole('heading', { name: /No .*cloud cycles saved yet/ })).toBeVisible();
  expect(JSON.stringify(await cloudList(page))).not.toContain('e2e save');
});

test('premium account: saves, loads and deletes; a lapsed account can still load and delete', async ({ page }) => {
  const account = await signUp(page);
  created.userIds.push(account.id);
  await ensureAccountRow(page, account);
  const { subscription } = await subscribeOnTestClock(account, created.clockIds);
  await expectEntitlement(page, { premiumActive: true, effectiveSource: 'stripe' });

  const labels = [`e2e save ${Date.now()}`, `e2e lapsed ${Date.now()}`];
  for (const label of labels) {
    await open(page, '/forecast/severe');
    const dialog = await openPremiumSaveDialog(page);
    await dialog.getByLabel('Cycle name').fill(label);
    await dialog.getByRole('button', { name: 'Save to Cloud' }).click();
    await expect(dialog).toBeHidden();
  }
  expect(JSON.stringify(await cloudList(page))).toContain(labels[0]);

  const card = (label: string) => page.locator('.cloud-cycle-card').filter({ has: page.getByRole('heading', { name: label, exact: true }) });
  const loadThenDelete = async (label: string, openDialog = openPremiumSaveDialog) => {
    await open(page, '/cloud');
    await card(label).getByRole('button', { name: 'Load' }).click();
    await page.waitForURL((url) => url.pathname.startsWith('/forecast'));
    await expect(await openDialog(page)).toContainText(label);

    await open(page, '/cloud');
    await card(label).getByRole('button', { name: 'Delete' }).click();
    await card(label).locator('.cloud-cycle-delete-prompt').getByRole('button', { name: 'Delete' }).click();
    await expect(card(label)).toHaveCount(0);
    expect(JSON.stringify(await cloudList(page))).not.toContain(label);
  };

  await loadThenDelete(labels[0]);
  await stripeApi()('DELETE', `subscriptions/${subscription.id}`);
  await expectEntitlement(page, { premiumActive: false, billingStatus: 'canceled' });
  await loadThenDelete(labels[1], openSaveDialog);
});
