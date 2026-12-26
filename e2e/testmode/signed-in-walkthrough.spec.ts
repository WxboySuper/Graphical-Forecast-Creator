/** Signed-in Clerk+D1 workflows on the private v3 test copy. */
import { expect, test } from '@playwright/test';
import { api, cleanUp, ensureAccountRow, preparePage, signUp, skipReason, testEnv } from './fixtures';

const created = { userIds: [] as string[] };
test.skip(!testEnv.ready, skipReason || 'test-mode credentials are not configured');
test.afterAll(async () => cleanUp(created));

test('signed-in account settings, workflow awareness and custom products', async ({ page }) => {
  await preparePage(page);
  const account = await signUp(page);
  created.userIds.push(account.id);
  await ensureAccountRow(page, account);

  let settings = await api(page, '/api/user/settings');
  await expect.poll(async () => {
    settings = await api(page, '/api/user/settings');
    return settings.body?.settings ?? null;
  }, { timeout: 30_000 }).not.toBeNull();
  expect(settings.status).toBe(200);
  expect((await api(page, '/api/user/settings', 'PUT', settings.body ?? {})).status).toBe(200);

  const awareness = await api(page, '/api/workflow-awareness');
  expect(awareness.status).toBe(200);
  const products = await api(page, '/api/custom-products');
  expect(products.status).toBe(200);
});
