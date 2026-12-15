import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The Clerk+D1 Worker rejects every browser envelope unless it holds the DSN.
// Both the release deploy and the emergency redeploy run the shared
// deploy-workers.yml steps, so the secret is set there before deploying.
test('beta deploy gives the Clerk+D1 Worker the browser Sentry DSN before deploying it', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/deploy-workers.yml', import.meta.url), 'utf8');
  assert.match(workflow, /SENTRY_BROWSER_DSN: \$\{\{ secrets\.VITE_SENTRY_DSN \}\}/);
  assert.match(workflow, /printf '%s' "\$SENTRY_BROWSER_DSN" \| pnpm dlx wrangler@\$WRANGLER_VERSION secret put SENTRY_BROWSER_DSN --config cloudflare\/wrangler\.beta\.clerk-d1\.generated\.jsonc[\s\S]*?wrangler@\$WRANGLER_VERSION deploy --config cloudflare\/wrangler\.beta\.clerk-d1\.generated\.jsonc/);
});

test('the beta release deploys through the shared emergency redeploy workflow', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/release-beta.yml', import.meta.url), 'utf8');
  assert.match(workflow, /uses: \.\/\.github\/workflows\/deploy-workers\.yml/);
});
