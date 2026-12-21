import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The Clerk+D1 Worker rejects every browser envelope unless it holds the DSN.
// Both the release deploy and the emergency redeploy run the shared
// deploy-workers.yml steps, so the secret travels with that deploy. A separate
// `secret put` is refused by Cloudflare whenever the Worker's latest version is
// not the deployed one, which blocked beta.37 onwards.
test('beta deploy uploads the browser Sentry DSN together with the Clerk+D1 Worker', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/deploy-workers.yml', import.meta.url), 'utf8');
  assert.match(workflow, /SENTRY_BROWSER_DSN: \$\{\{ secrets\.VITE_SENTRY_DSN \}\}/);
  assert.doesNotMatch(workflow, /secret put SENTRY_BROWSER_DSN/);
  assert.match(workflow, /SECRETS_ARGS=\(--secrets-file "\$SECRETS_FILE"\)/);
  assert.match(workflow, /wrangler@\$WRANGLER_VERSION deploy --config cloudflare\/wrangler\.beta\.clerk-d1\.generated\.jsonc "\$\{SECRETS_ARGS\[@\]\}"/);
});

test('the beta release deploys through the shared emergency redeploy workflow', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/release-beta.yml', import.meta.url), 'utf8');
  assert.match(workflow, /uses: \.\/\.github\/workflows\/deploy-workers\.yml/);
});

test('beta deploy uploads the status sync trigger secret with the Worker', () => {
  const deploy = readFileSync(new URL('../../.github/workflows/deploy-workers.yml', import.meta.url), 'utf8');
  const release = readFileSync(new URL('../../.github/workflows/release-beta.yml', import.meta.url), 'utf8');
  assert.match(deploy, /OPS_HEARTBEAT_SECRET: \$\{\{ secrets\.OPS_HEARTBEAT_SECRET \}\}/);
  assert.match(deploy, /\["SENTRY_BROWSER_DSN", "OPS_HEARTBEAT_SECRET"\]/);
  assert.match(release, /OPS_HEARTBEAT_SECRET: \$\{\{ secrets\.OPS_HEARTBEAT_SECRET \}\}/);
});
