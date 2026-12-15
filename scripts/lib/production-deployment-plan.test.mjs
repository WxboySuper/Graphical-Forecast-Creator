import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildProductionDeploymentPlan, formatProductionDeploymentPlan, verifyProductionDeploymentPlan } from './production-deployment-plan.mjs';

const manifest = JSON.parse(readFileSync(new URL('../../cloudflare/workers.json', import.meta.url), 'utf8'));
const feedback = manifest.workers.find(({ name }) => name === 'gfc-feedback');
const sourceSha = '0123456789abcdef0123456789abcdef01234567';

test('production plan records the source, selected Worker reason, D1 migrations, and VPS action', () => {
  const plan = buildProductionDeploymentPlan({
    manifest,
    sourceRef: 'stable/2.x',
    sourceSha,
    appVersion: '2.1.0',
    releaseTag: 'v2.1',
    deployAction: 'live',
    selectedDeployments: [{ worker: feedback, reason: 'watchPaths matched: cloudflare/feedback/store.mjs', changedPaths: ['cloudflare/feedback/store.mjs'] }],
    workerFrontendsEnabled: true,
    marketingAvailable: true,
    deployVpsFrontend: false,
    baselineState: { 'gfc-feedback': sourceSha },
  });

  assert.equal(plan.source.sha, sourceSha);
  assert.deepEqual(plan.workerNames, ['gfc-feedback', 'gfc-production', 'gfc-marketing']);
  assert.equal(plan.workerDeployments[0].reason, 'watchPaths matched: cloudflare/feedback/store.mjs');
  assert.deepEqual(plan.workerDeployments[0].migrationFiles.map(({ name }) => name), [
    '0001_feedback.sql',
    '0002_admin_feedback_indexes.sql',
    '0003_feedback_inbox_status.sql',
    '0004_feedback_discord_thread.sql',
    '0005_premium_upgrade_survey_category.sql',
  ]);
  assert.equal(plan.vps.action, 'live');
  assert.match(formatProductionDeploymentPlan(plan), /watchPaths matched: cloudflare\/feedback\/store\.mjs/);
  assert.match(formatProductionDeploymentPlan(plan), /0005_premium_upgrade_survey_category\.sql/);
});

test('deployment validation rejects a changed approved worker set or D1 migration file', () => {
  const plan = buildProductionDeploymentPlan({
    manifest,
    sourceRef: 'stable/2.x',
    sourceSha,
    appVersion: '2.1.0',
    releaseTag: 'v2.1',
    deployAction: 'live',
    selectedDeployments: [{ worker: feedback, reason: 'manual selection', changedPaths: [] }],
    workerFrontendsEnabled: false,
    marketingAvailable: false,
    deployVpsFrontend: false,
    baselineState: {},
  });

  assert.deepEqual(verifyProductionDeploymentPlan({ plan, manifest, sourceSha, deployAction: 'live' }), ['gfc-feedback']);
  assert.throws(() => verifyProductionDeploymentPlan({ plan: { ...plan, workerNames: [] }, manifest, sourceSha, deployAction: 'live' }), /workerNames do not match/);
  const changedMigrationPlan = structuredClone(plan);
  changedMigrationPlan.workerDeployments[0].migrationFiles[0].sha256 = '0'.repeat(64);
  assert.throws(() => verifyProductionDeploymentPlan({ plan: changedMigrationPlan, manifest, sourceSha, deployAction: 'live' }), /migration files differ/);
  assert.throws(() => verifyProductionDeploymentPlan({ plan, manifest, sourceSha: 'abcdef0123456789abcdef0123456789abcdef01', deployAction: 'live' }), /source SHA differs/);
});

test('non-live production actions cannot include production Worker deploys', () => {
  const plan = buildProductionDeploymentPlan({
    manifest,
    sourceRef: 'stable/2.x',
    sourceSha,
    appVersion: '2.1.0',
    releaseTag: 'v2.1',
    deployAction: 'stage',
    selectedDeployments: [{ worker: feedback, reason: 'manual selection', changedPaths: [] }],
    workerFrontendsEnabled: true,
    marketingAvailable: true,
    deployVpsFrontend: false,
    baselineState: {},
  });

  assert.deepEqual(plan.workerNames, []);
  assert.equal(plan.vps.action, 'stage');
  assert.deepEqual(verifyProductionDeploymentPlan({ plan, manifest, sourceSha, deployAction: 'stage' }), []);
});

test('workers-only plans show only Worker and D1 changes', () => {
  const plan = buildProductionDeploymentPlan({
    manifest,
    sourceRef: 'stable/2.x',
    sourceSha,
    appVersion: '2.1.0',
    releaseTag: 'v2.1',
    deployAction: 'live',
    selectedDeployments: [{ worker: feedback, reason: 'operator selected gfc-feedback', changedPaths: [] }],
    workerFrontendsEnabled: true,
    marketingAvailable: true,
    deployVpsFrontend: false,
    baselineState: {},
    scope: 'workers-only',
  });

  assert.equal(plan.scope, 'workers-only');
  assert.deepEqual(plan.workerNames, ['gfc-feedback']);
  assert.deepEqual(plan.vps, { deploy: false, action: 'none', deployFrontend: false });
  assert.deepEqual(plan.sentrySourceMaps, { production: false, stagingPreview: false });
  assert.deepEqual(verifyProductionDeploymentPlan({ plan, manifest, sourceSha, deployAction: 'live', scope: 'workers-only' }), ['gfc-feedback']);
  assert.throws(() => verifyProductionDeploymentPlan({ plan, manifest, sourceSha, deployAction: 'live', scope: 'full' }), /scope differs/);
});
