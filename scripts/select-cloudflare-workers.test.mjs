import assert from 'node:assert/strict';
import test from 'node:test';
import { selectWorkers } from './select-cloudflare-workers.mjs';

test('production selection includes a Worker only when its watched files changed', () => {
  assert.deepEqual(selectWorkers('production', ['cloudflare/feedback/store.mjs']).map(({ name }) => name), ['gfc-feedback']);
  assert.deepEqual(selectWorkers('production', ['cloudflare/telemetry/migrations/0002.sql']).map(({ name }) => name), ['gfc-telemetry']);
  assert.deepEqual(selectWorkers('production', ['src/App.tsx']), []);
});

test('manual redeploy selection can name one Worker or all shared Workers', () => {
  assert.deepEqual(selectWorkers('production', [], 'feedback').map(({ name }) => name), ['gfc-feedback']);
  assert.deepEqual(selectWorkers('production', [], 'all').map(({ name }) => name), ['gfc-feedback', 'gfc-telemetry']);
});

test('undeployed gfc-tstm config is not selected', () => {
  assert.deepEqual(selectWorkers('production', ['cloudflare/tstm-worker.mjs', 'cloudflare/wrangler.tstm.jsonc']), []);
});
