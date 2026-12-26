/**
 * Accounts, Clerk UI steps and Stripe test-clock helpers for the test-mode specs.
 */
import { randomBytes } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import {
  createClerkClient, createStripeClient, frontendApiHost, loadTestEnv,
} from '../../scripts/v3-testmode/lib.mjs';

export const testEnv = loadTestEnv();
export const skipReason = testEnv.ready ? '' : testEnv.reason;

/** Clerk's fixed code for +clerk_test addresses on development instances. */
const CLERK_TEST_CODE = '424242';
const DAY = 24 * 60 * 60;

const requireEnv = () => {
  if (!testEnv.ready) throw new Error(testEnv.reason);
  return testEnv;
};
export const stripeApi = () => createStripeClient(requireEnv().keys.STRIPE_SECRET_KEY);
const clerkApi = () => createClerkClient(requireEnv().keys.CLERK_SECRET_KEY);

export type Account = { email: string; password: string; id: string };

export const newCredentials = () => ({
  email: `gfc-v3-e2e-${randomBytes(6).toString('hex')}+clerk_test@example.com`,
  password: `Gfc!${randomBytes(18).toString('base64url')}`,
});

/** Accepts the app agreements and adds a Clerk testing token to Frontend API calls, which skips bot protection. */
export async function preparePage(page: Page): Promise<void> {
  const { keys } = requireEnv();
  const { token } = await clerkApi()('POST', 'testing_tokens');
  await page.context().route(`https://${frontendApiHost(keys.CLERK_PUBLISHABLE_KEY)}/v1/**`, async (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set('__clerk_testing_token', token);
    await route.continue({ url: url.toString() });
  });
  // The test copy is a beta build (privacy version 6) whatever this runner's VITE_BUILD_TARGET says.
  await page.addInitScript(() => {
    localStorage.setItem('gfc-tos-accepted', '4');
    localStorage.setItem('gfc-privacy-policy-accepted', '6');
    localStorage.setItem('gfc-telemetry-consent', 'denied');
  });
}

type ClerkWindow = Window & {
  Clerk?: { publishableKey?: string; user?: { id: string } | null; session?: { getToken(): Promise<string> } | null; signOut(): Promise<void> };
};

const signedInId = (page: Page) => page.evaluate(() => (window as ClerkWindow).Clerk?.user?.id ?? null).catch((error: Error) => {
  // Sign-out and sign-in redirect the page; only that is expected here.
  if (error.message.includes('Execution context was destroyed')) return null;
  throw error;
});

async function openAuthCard(page: Page, mode: 'Sign in' | 'Create account'): Promise<void> {
  const { origin, keys } = requireEnv();
  await expect(async () => { await page.goto(`${origin}/account`); }).toPass({ timeout: 30_000 });
  await page.getByRole('group', { name: 'Choose account action' }).getByRole('button', { name: mode }).click();
  await expect.poll(() => page.evaluate(() => (window as ClerkWindow).Clerk?.publishableKey ?? ''), {
    message: 'the deployed app must be built with the same publishable key',
  }).toBe(keys.CLERK_PUBLISHABLE_KEY);
}

/** Enters the fixed code whenever Clerk asks for one (sign-up, or a new-device check), until signed in. */
async function finishVerification(page: Page): Promise<void> {
  const code = page.locator('input[autocomplete="one-time-code"]').first();
  let entered = false;
  await expect.poll(async () => {
    if (await signedInId(page)) return true;
    if (!entered && await code.isVisible()) {
      await code.click();
      await code.pressSequentially(CLERK_TEST_CODE);
      entered = true;
    }
    return false;
  }, { timeout: 60_000 }).toBe(true);
}

const submitClerkForm = (page: Page) => page.locator('.cl-formButtonPrimary:visible').click();

export async function signUp(page: Page): Promise<Account> {
  const credentials = newCredentials();
  await openAuthCard(page, 'Create account');
  await page.locator('input[name="emailAddress"]').fill(credentials.email);
  for (const name of ['firstName', 'lastName']) {
    const field = page.locator(`input[name="${name}"]`);
    if (await field.isVisible()) await field.fill('Test');
  }
  await page.locator('input[name="password"]').fill(credentials.password);
  const legal = page.locator('input[name="legalAccepted"]');
  if (await legal.isVisible()) await legal.check();
  await submitClerkForm(page);
  await finishVerification(page);
  let id: string | null = null;
  await expect.poll(async () => (id = await signedInId(page))).not.toBeNull();
  return { ...credentials, id: id as unknown as string };
}

export async function signIn(page: Page, account: Account): Promise<void> {
  await openAuthCard(page, 'Sign in');
  await page.locator('input[name="identifier"]').fill(account.email);
  const password = page.locator('input[name="password"]:not([tabindex="-1"])');
  if (!await password.isVisible()) await submitClerkForm(page);
  await password.fill(account.password);
  await submitClerkForm(page);
  await finishVerification(page);
}

export async function signOut(page: Page): Promise<void> {
  await page.evaluate(() => (window as ClerkWindow).Clerk?.signOut());
  await expect.poll(() => signedInId(page)).toBeNull();
}

/** Calls the test Worker with the signed-in session, as the app does. */
export async function api(page: Page, path: string, method = 'GET', body?: unknown) {
  return page.evaluate(async (request) => {
    const token = await (window as ClerkWindow).Clerk?.session?.getToken();
    const response = await fetch(request.path, {
      method: request.method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  }, { path, method, body });
}

/** Bootstraps the D1 user row, which webhooks need in order to find the account. */
export async function ensureAccountRow(page: Page, account: Account): Promise<void> {
  await expect.poll(async () => (await api(page, '/api/me/bootstrap')).body?.user?.id, { timeout: 60_000 }).toBe(account.id);
}

export const readEntitlement = async (page: Page) => (await api(page, '/api/user/entitlement')).body?.entitlement ?? null;

/** Waits for Stripe's webhook to reach the Worker and change the stored entitlement. */
export async function expectEntitlement(page: Page, expected: Record<string, unknown>): Promise<void> {
  await expect.poll(() => readEntitlement(page), { timeout: 3 * 60_000, intervals: [3_000] }).toMatchObject(expected);
}

export const periodEnd = (subscription: { current_period_end?: number; items: { data: Array<{ current_period_end?: number }> } }): number =>
  (subscription.items.data[0]?.current_period_end ?? subscription.current_period_end) as number;

/** Makes a test card the customer's default for later invoices. */
export async function setDefaultCard(customer: string, testMethod: string): Promise<void> {
  const stripe = stripeApi();
  const method = await stripe('POST', `payment_methods/${testMethod}/attach`, { customer });
  await stripe('POST', `customers/${customer}`, { invoice_settings: { default_payment_method: method.id } });
}

/**
 * Subscribes the account on a new test clock. The metadata is what the Worker uses to map
 * events to a user, matching what its own Checkout sessions put on a subscription.
 */
export async function subscribeOnTestClock(account: Account, clockIds: string[]) {
  const stripe = stripeApi();
  const prices = await stripe('GET', 'prices', { lookup_keys: ['gfc_v3_test_monthly'], active: true });
  expect(prices.data.length, 'run the setup script first').toBe(1);
  const clock = await stripe('POST', 'test_helpers/test_clocks', { frozen_time: Math.floor(Date.now() / 1000), name: 'gfc-v3-test e2e' });
  clockIds.push(clock.id); // Recorded at once, so a later failure still cleans it (and its customer) up.
  const customer = await stripe('POST', 'customers', { email: account.email, test_clock: clock.id, metadata: { clerkId: account.id } });
  await setDefaultCard(customer.id, 'pm_card_visa');
  const subscription = await stripe('POST', 'subscriptions', {
    customer: customer.id, items: [{ price: prices.data[0].id }], metadata: { clerkId: account.id, plan: 'monthly' },
  });
  return { clockId: clock.id as string, customerId: customer.id as string, subscription };
}

/** Advances a clock and waits until Stripe has finished generating the resulting objects. */
export async function advanceClock(clockId: string, to: number): Promise<void> {
  const stripe = stripeApi();
  await stripe('POST', `test_helpers/test_clocks/${clockId}/advance`, { frozen_time: to });
  await expect.poll(async () => (await stripe('GET', `test_helpers/test_clocks/${clockId}`)).status, { timeout: 5 * 60_000, intervals: [3_000] }).toBe('ready');
}

/** A day past the period end, so the renewal invoice has been finalized and charged. */
export const afterPeriod = (end: number) => end + DAY;

/** Checkout customers are found by the account's email, so one is removed even if the spec failed early. */
async function deleteCustomers(stripe: ReturnType<typeof stripeApi>, email: string): Promise<void> {
  const { data } = await stripe('GET', 'customers', { email, limit: 10 });
  for (const customer of data) await stripe('DELETE', `customers/${customer.id}`);
}

/** Best-effort removal of everything a spec created; deleting a clock also deletes its customers. */
export async function cleanUp(created: { userIds?: string[]; clockIds?: string[]; emails?: string[] }): Promise<void> {
  if (!testEnv.ready) return;
  const stripe = stripeApi();
  const clerk = clerkApi();
  const results = [
    ...await Promise.allSettled((created.clockIds ?? []).map((id) => stripe('DELETE', `test_helpers/test_clocks/${id}`))),
    ...await Promise.allSettled([
      ...(created.emails ?? []).map((email) => deleteCustomers(stripe, email)),
      ...(created.userIds ?? []).map((id) => clerk('DELETE', `users/${id}`)),
    ]),
  ];
  const failed = results.filter((result) => result.status === 'rejected').length;
  if (failed) console.warn(`${failed} test objects could not be removed; delete them in the test dashboards.`);
}
