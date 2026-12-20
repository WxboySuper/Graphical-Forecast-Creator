import assert from 'node:assert/strict';
import test from 'node:test';
import { planWorkerDeployments, selectWorkers, selectWorkersSince } from './select-cloudflare-workers.mjs';

test('production selection includes a Worker only when its watched files changed', () => {
  assert.deepEqual(selectWorkers('production', ['cloudflare/feedback/store.mjs']).map(({ name }) => name), ['gfc-feedback']);
  assert.deepEqual(selectWorkers('production', ['cloudflare/telemetry/migrations/0002.sql']).map(({ name }) => name), ['gfc-telemetry']);
  assert.deepEqual(selectWorkers('production', ['src/App.tsx']), []);
});

test('manual redeploy selection can name one Worker or all shared Workers', () => {
  assert.deepEqual(selectWorkers('production', [], 'feedback').map(({ name }) => name), ['gfc-feedback']);
  assert.deepEqual(selectWorkers('production', [], 'all').map(({ name }) => name), ['gfc-feedback', 'gfc-telemetry']);
  assert.throws(() => selectWorkers('production', [], 'telemtry'), /Unknown Worker selection/);
  assert.throws(() => planWorkerDeployments('production', {}, 'HEAD', 'telemtry'), /Unknown Worker selection/);
});

test('undeployed gfc-tstm config is not selected', () => {
  assert.deepEqual(selectWorkers('production', ['cloudflare/tstm-worker.mjs', 'cloudflare/wrangler.tstm.jsonc']), []);
});

test('shared feedback helpers select both dependent production Workers', () => {
  for (const path of ['cloudflare/feedback/auth.mjs', 'cloudflare/feedback/access.mjs', 'cloudflare/feedback/response.mjs']) {
    assert.deepEqual(selectWorkers('production', [path]).map(({ name }) => name), ['gfc-feedback', 'gfc-telemetry']);
  }
});

test('per Worker baselines select a redeployed Worker even when the other is current', () => {
  const selected = selectWorkersSince('production', { 'gfc-feedback': 'HEAD', 'gfc-telemetry': '' }, 'HEAD');
  assert.deepEqual(selected.map(({ name }) => name), ['gfc-telemetry']);
});

test('a missing deployed baseline safely selects that Worker for redeployment', () => {
  const selected = selectWorkersSince('production', { 'gfc-feedback': 'missing-pruned-commit', 'gfc-telemetry': 'HEAD' }, 'HEAD');
  assert.deepEqual(selected.map(({ name }) => name), ['gfc-feedback']);
});
