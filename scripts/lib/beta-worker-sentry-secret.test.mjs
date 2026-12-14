import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The Clerk+D1 Worker rejects every browser envelope unless it holds the DSN,
// and that backend skips the VPS env file that normally supplies it.
test('beta release gives the Clerk+D1 Worker the browser Sentry DSN before deploying it', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/release-beta.yml', import.meta.url), 'utf8');
  assert.match(workflow, /SENTRY_BROWSER_DSN: \$\{\{ env\.BETA_AUTH_BACKEND_RESOLVED == 'clerk-d1' && secrets\.VITE_SENTRY_DSN \|\| '' \}\}/);
  assert.match(workflow, /printf '%s' "\$SENTRY_BROWSER_DSN" \| pnpm dlx wrangler@[\d.]+ secret put SENTRY_BROWSER_DSN --config cloudflare\/wrangler\.beta\.clerk-d1\.generated\.jsonc[\s\S]*?wrangler@[\d.]+ deploy --config cloudflare\/wrangler\.beta\.clerk-d1\.generated\.jsonc/);
});
