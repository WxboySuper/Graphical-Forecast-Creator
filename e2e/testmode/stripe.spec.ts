/**
 * Stripe test-mode billing on the gfc-v3-test copy: hosted Checkout with a test card,
 * premium granted by the webhook, then renewal, failed payment and cancellation on test clocks.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  advanceClock, afterPeriod, api, cleanUp, ensureAccountRow, expectEntitlement, periodEnd, preparePage,
  readEntitlement, signUp, skipReason, stripeApi, subscribeOnTestClock, testEnv, setDefaultCard,
} from './fixtures';

const created = { userIds: [] as string[], clockIds: [] as string[], customerIds: [] as string[] };

test.skip(!testEnv.ready, skipReason);
test.beforeEach(async ({ page }) => preparePage(page));
test.afterAll(async () => cleanUp(created));

async function newAccount(page: Page) {
  const account = await signUp(page);
  created.userIds.push(account.id);
  await ensureAccountRow(page, account);
  return account;
}

/** Fills Stripe's hosted page. Stripe does not promise these selectors; update them here if the page changes. */
async function payWithTestCard(page: Page): Promise<void> {
  const cardChoice = page.getByTestId('card-accordion-item-button');
  await page.locator('#cardNumber').or(cardChoice).first().waitFor();
  if (await cardChoice.isVisible()) await cardChoice.click();
  await page.locator('#cardNumber').fill('4242424242424242');
  await page.locator('#cardExpiry').fill('12 / 40');
  await page.locator('#cardCvc').fill('123');
  await page.locator('#billingName').fill('Test Forecaster');
  const postalCode = page.locator('#billingPostalCode');
  if (await postalCode.isVisible()) await postalCode.fill('73019');
  const link = page.locator('#enableStripePass');
  if (await link.isVisible()) await link.uncheck();
  await page.getByTestId('hosted-payment-submit-button').click();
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
  created.customerIds.push(stripeCustomerId);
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
  const { clockId, customerId, subscription } = await subscribeOnTestClock(account);
  created.clockIds.push(clockId);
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
  const { clockId, subscription } = await subscribeOnTestClock(account);
  created.clockIds.push(clockId);
  await expectEntitlement(page, { premiumActive: true });

  await stripeApi()('POST', `subscriptions/${subscription.id}`, { cancel_at_period_end: true });
  await expectEntitlement(page, { premiumActive: true, cancelAtPeriodEnd: true });

  await advanceClock(clockId, afterPeriod(periodEnd(subscription)));
  await expectEntitlement(page, { premiumActive: false, billingStatus: 'canceled' });
});
