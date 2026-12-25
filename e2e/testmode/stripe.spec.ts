/**
 * Stripe test-mode billing on the gfc-v3-test copy: hosted Checkout with a test card,
 * premium granted by the webhook, then renewal, failed payment and cancellation on test clocks.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  advanceClock, afterPeriod, api, cleanUp, ensureAccountRow, expectEntitlement, periodEnd, preparePage,
  readEntitlement, signUp, skipReason, stripeApi, subscribeOnTestClock, testEnv, setDefaultCard,
} from './fixtures';

const created = { userIds: [] as string[], clockIds: [] as string[], emails: [] as string[] };

test.skip(!testEnv.ready, skipReason);
test.beforeEach(async ({ page }) => preparePage(page));
test.afterAll(async () => cleanUp(created));

async function newAccount(page: Page) {
  const account = await signUp(page);
  created.userIds.push(account.id);
  created.emails.push(account.email);
  await ensureAccountRow(page, account);
  return account;
}

/** Fills Stripe's hosted page. Stripe does not promise these selectors; update them here if the page changes. */
async function payWithTestCard(page: Page): Promise<void> {
  const frame = () => page.frames().find((item) => item.url().includes('elements-inner-habanero'));
  await expect.poll(() => frame()?.getByText('Card', { exact: true }).first().isVisible() ?? false, { timeout: 60_000 }).toBe(true);
  const form = frame()!;
  await form.getByText('Card', { exact: true }).first().click({ force: true });
  await form.locator('#payment-numberInput').fill('4242424242424242');
  await form.locator('#payment-expiryInput').fill('12 / 40');
  await form.locator('#payment-cvcInput').fill('123');
  await form.locator('#payment-nameInput').fill('Test Forecaster');
  const postalCode = form.locator('#payment-postalCodeInput');
  if (await postalCode.isVisible()) await postalCode.fill('73019');
  const link = form.locator('#payment-linkOptInInput');
  if (await link.isVisible()) await link.uncheck();
  // The pay button has moved between the page and the form frame, so look in every frame.
  await expect.poll(async () => {
    for (const item of page.frames()) {
      const pay = item.getByTestId('hosted-payment-submit-button').or(item.getByRole('button', { name: 'Subscribe', exact: true })).first();
      if (await pay.isVisible().catch(() => false)) { await pay.click(); return true; }
    }
    return false;
  }).toBe(true);
}

test('Checkout with a test card grants premium through the webhook, and cancelling removes it', async ({ page }) => {
  const account = await newAccount(page);
  expect((await api(page, '/api/billing/config')).body?.checkoutEnabled, 'run the setup script first').toBe(true);
  expect((await readEntitlement(page))?.premiumActive ?? false).toBe(false);

  const checkout = await api(page, '/api/billing/checkout', 'POST', { plan: 'monthly' });
  expect(checkout.status).toBe(200);
  await page.goto(checkout.body.url);
  await payWithTestCard(page);
  await page.waitForURL((url) => url.pathname === '/account' && url.searchParams.get('checkout') === 'success', { timeout: 60_000 });
  await expectEntitlement(page, { premiumActive: true, effectiveSource: 'stripe', billingStatus: 'active', planInterval: 'monthly' });

  const { stripeCustomerId, stripeSubscriptionId } = await readEntitlement(page);
  expect(stripeCustomerId).toBeTruthy();
  const subscription = await stripeApi()('GET', `subscriptions/${stripeSubscriptionId}`);
  expect(subscription.metadata.clerkId).toBe(account.id);

  const portal = await api(page, '/api/billing/portal', 'POST');
  expect(portal.status, 'save a customer portal configuration in the Stripe test dashboard').toBe(200);
  expect(new URL(portal.body.url).hostname).toBe('billing.stripe.com');

  await stripeApi()('DELETE', `subscriptions/${stripeSubscriptionId}`);
  await expectEntitlement(page, { premiumActive: false, billingStatus: 'canceled' });
});

test('test clock: renewal keeps premium, then a failed payment removes it', async ({ page }) => {
  const account = await newAccount(page);
  const { clockId, customerId, subscription } = await subscribeOnTestClock(account, created.clockIds);
  await expectEntitlement(page, { premiumActive: true, billingStatus: 'active' });
  const firstEnd = periodEnd(subscription);

  await advanceClock(clockId, afterPeriod(firstEnd));
  const renewed = await stripeApi()('GET', `subscriptions/${subscription.id}`);
  const secondEnd = periodEnd(renewed);
  expect(secondEnd).toBeGreaterThan(firstEnd);
  await expectEntitlement(page, { premiumActive: true, billingStatus: 'active', currentPeriodEnd: new Date(secondEnd * 1000).toISOString() });

  await setDefaultCard(customerId, 'pm_card_chargeCustomerFail');
  await advanceClock(clockId, afterPeriod(secondEnd));
  await expectEntitlement(page, { premiumActive: false, billingStatus: 'past_due' });
});

test('test clock: cancel at period end keeps premium until the period closes', async ({ page }) => {
  const account = await newAccount(page);
  const { clockId, subscription } = await subscribeOnTestClock(account, created.clockIds);
  await expectEntitlement(page, { premiumActive: true });

  await stripeApi()('POST', `subscriptions/${subscription.id}`, { cancel_at_period_end: true });
  await expectEntitlement(page, { premiumActive: true, cancelAtPeriodEnd: true });

  await advanceClock(clockId, afterPeriod(periodEnd(subscription)));
  await expectEntitlement(page, { premiumActive: false, billingStatus: 'canceled' });
});
