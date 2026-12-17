import assert from 'node:assert/strict';
import { appendFileSync, readFileSync } from 'node:fs';
import { verifyProductionDeploymentPlan } from './lib/production-deployment-plan-verifier.mjs';

const manifest = JSON.parse(readFileSync(new URL('../cloudflare/workers.json', import.meta.url), 'utf8'));
const plan = JSON.parse(readFileSync(process.env.PRODUCTION_PLAN_PATH || 'production-plan/plan.json', 'utf8'));
const baselineState = JSON.parse(readFileSync(process.env.BASELINE_STATE_FILE || 'production-plan/worker-state.json', 'utf8'));
const workerNames = verifyProductionDeploymentPlan({
  plan,
  manifest,
  sourceRef: process.env.SOURCE_REF,
  sourceSha: process.env.SOURCE_SHA,
  appVersion: process.env.APP_VERSION,
  releaseTag: process.env.RELEASE_TAG,
  deployAction: process.env.DEPLOY_ACTION,
  baselineState,
  workerFrontendsEnabled: process.env.WORKER_FRONTENDS_ENABLED === 'true',
  marketingAvailable: process.env.MARKETING_AVAILABLE === 'true',
  scope: process.env.PLAN_SCOPE || 'full',
});
if (process.env.DEPLOY_VPS_FRONTEND !== undefined) {
  assert.equal(plan.vps.deployFrontend, process.env.DEPLOY_VPS_FRONTEND === 'true', 'VPS frontend selection differs from the approved plan');
}

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `worker_count=${plan.workerDeployments.length}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `frontend_worker_names=${JSON.stringify(plan.frontendWorkers.map(({ name }) => name))}\n`);
}
process.stdout.write(`Verified approved production plan for ${workerNames.length} D1 Workers and ${plan.frontendWorkers.length} frontend Workers.\n`);
