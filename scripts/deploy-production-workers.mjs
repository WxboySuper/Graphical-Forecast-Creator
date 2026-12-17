import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { verifyProductionDeploymentPlan } from './lib/production-deployment-plan-verifier.mjs';

const manifest = JSON.parse(readFileSync(new URL('../cloudflare/workers.json', import.meta.url), 'utf8'));
const planPath = process.env.PRODUCTION_PLAN_PATH || 'production-plan/plan.json';
const workerStatePath = process.env.PRODUCTION_WORKER_STATE_PATH || 'production-plan/worker-state.json';
const plan = JSON.parse(readFileSync(planPath, 'utf8'));
const state = JSON.parse(readFileSync(workerStatePath, 'utf8'));
const sourceSha = process.env.SOURCE_SHA;
assert.ok(sourceSha, 'SOURCE_SHA is required');
const workers = verifyProductionDeploymentPlan({
  plan,
  manifest,
  sourceRef: process.env.SOURCE_REF,
  sourceSha,
  appVersion: process.env.APP_VERSION,
  releaseTag: process.env.RELEASE_TAG,
  deployAction: process.env.DEPLOY_ACTION || plan.deployAction,
  baselineState: state,
  workerFrontendsEnabled: process.env.WORKER_FRONTENDS_ENABLED === 'true',
  marketingAvailable: process.env.MARKETING_AVAILABLE === 'true',
  scope: process.env.PLAN_SCOPE || plan.scope,
});
assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), sourceSha, 'Checked out source does not match approved plan');

const wranglerVersion = manifest.wranglerVersion;
const runWrangler = (args) => execFileSync('pnpm', ['dlx', `wrangler@${wranglerVersion}`, ...args], { stdio: 'inherit' });
for (const planned of plan.workerDeployments) {
  if (planned.migrateBeforeDeploy) {
    const backup = `${process.env.RUNNER_TEMP}/worker-d1-backups/${planned.name}.sql`;
    const verified = `${backup}.verified`;
    const object = `${manifest.productionD1BackupBucket}/production-worker-d1-backups/${planned.name}/${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}.sql`;
    mkdirSync(`${process.env.RUNNER_TEMP}/worker-d1-backups`, { recursive: true });
    runWrangler(['d1', 'export', planned.d1Database, '--remote', '--skip-confirmation', '--output', backup, '--config', planned.config]);
    assert.ok(readFileSync(backup).length > 0, `Empty D1 backup for ${planned.name}`);
    runWrangler(['r2', 'object', 'put', '--remote', object, '--file', backup, '--config', planned.config]);
    runWrangler(['r2', 'object', 'get', '--remote', object, '--file', verified, '--config', planned.config]);
    assert.ok(readFileSync(verified).length > 0, `Empty verified D1 backup for ${planned.name}`);
    assert.ok(readFileSync(backup).equals(readFileSync(verified)), `Production D1 backup verification failed for ${planned.name}`);
    runWrangler(['d1', 'migrations', 'apply', planned.d1Database, '--remote', '--config', planned.config]);
  }
  runWrangler(['deploy', '--config', planned.config]);
  state[planned.name] = sourceSha;
}

writeFileSync(workerStatePath, `${JSON.stringify(state, null, 2)}\n`);
process.stdout.write(`Deployed approved Workers: ${workers.join(', ') || 'none'}\n`);
