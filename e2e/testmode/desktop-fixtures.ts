/** Desktop Clerk sign-in steps for the Electron CDP test runner. */
import { expect, type Page } from '@playwright/test';
import { preparePage, testEnv, type Account } from './fixtures';

type ClerkWindow = Window & {
  Clerk?: { user?: { id: string } | null };
};

const signedInId = (page: Page) => page.evaluate(() => (window as ClerkWindow).Clerk?.user?.id ?? null).catch((error: Error) => {
  if (error.message.includes('Execution context was destroyed')) return null;
  throw error;
});

const submitClerkForm = (page: Page) => page.locator('.cl-formButtonPrimary:visible').click();

/** Signs in through the desktop account page's Clerk card and waits for Clerk to restore the user. */
export async function signInDesktop(page: Page, account: Account): Promise<void> {
  if (!testEnv.ready) throw new Error(testEnv.reason);
  await preparePage(page);
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (!url.pathname.startsWith('/v1/') || !url.host.endsWith('.clerk.accounts.dev')) return;
    // Only status words and error codes: bodies carry tokens and account details.
    response.json().then((body) => console.info('CLERK', url.pathname.replace(/_[A-Za-z0-9]+/g, '_x'), response.status(),
      response.request().method(), body?.response?.status ?? '', body?.response?.second_factor_verification?.status ?? '',
      JSON.stringify((body?.errors ?? []).map((e: { code: string; message: string }) => [e.code, e.message])))).catch(() => {});
  });
  await page.goto(`${testEnv.origin}/account`);
  await expect(page.getByTestId('desktop-sign-in-panel')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('input[name="identifier"]').fill(account.email);
  const password = page.locator('input[name="password"]:not([tabindex="-1"])');
  if (!await password.isVisible()) await submitClerkForm(page);
  await password.fill(account.password);
  await submitClerkForm(page);
  const code = page.locator('input[autocomplete="one-time-code"]:visible').first();
  await expect(code).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: /Resend/ })).toBeVisible({ timeout: 60_000 });
  // Typing the code before Clerk has sent it is rejected, so list what was requested and give it time.
  await page.waitForTimeout(8_000);
  console.info('PAGE REQUESTS', await page.evaluate(() => performance.getEntriesByType('resource')
    .filter((entry) => entry.name.includes('/v1/client'))
    .map((entry) => `${new URL(entry.name).pathname.replace(/_[A-Za-z0-9]{10,}/g, '_x')} ${(entry as PerformanceResourceTiming).responseStatus}`)));
  await code.click();
  await code.pressSequentially('424242');
  await expect.poll(() => signedInId(page), { timeout: 60_000 }).not.toBeNull();
}

