import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('publish-sentry-sourcemaps exits cleanly when Sentry is not configured', () => {
  const result = spawnSync(
    process.execPath,
    ['scripts/publish-sentry-sourcemaps.mjs'],
    {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: { ...process.env, SENTRY_AUTH_TOKEN: '', SENTRY_ORG: '', SENTRY_PROJECT: '' },
    }
  );
  assert.equal(result.status, 0);
  assert.match(result.stdout.toString(), /skipping upload/i);
});
