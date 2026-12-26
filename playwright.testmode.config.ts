/**
 * Runs the Clerk and Stripe test-mode specs against the deployed gfc-v3-test copy.
 * Traces, screenshots and video stay off: they would capture tokens and the test URL.
 * Without keys every spec skips. See scripts/v3-testmode/README.md.
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/testmode',
  outputDir: './test-results/testmode',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 10 * 60_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
});
