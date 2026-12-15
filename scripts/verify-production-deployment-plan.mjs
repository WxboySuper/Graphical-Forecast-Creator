import assert from 'node:assert/strict';
import { appendFileSync, readFileSync } from 'node:fs';
import { verifyProductionDeploymentPlan } from './lib/production-deployment-plan.mjs';

const manifest = JSON.parse(readFileSync(new URL('../cloudflare/workers.json', import.meta.url), 'utf8'));
const plan = JSON.parse(readFileSync(process.env.PRODUCTION_PLAN_PATH || 'production-plan/plan.json', 'utf8'));
const workerNames = verifyProductionDeploymentPlan({
  plan,
  manifest,
  sourceSha: process.env.SOURCE_SHA,
  deployAction: process.env.DEPLOY_ACTION,
});
assert.equal(plan.vps.deploy, plan.deployAction !== 'none', 'VPS plan does not match the approved action');
assert.equal(plan.vps.action, plan.deployAction, 'VPS action differs from the approved action');
assert.deepEqual(plan.sentrySourceMaps, {
  production: plan.deployAction !== 'none',
  stagingPreview: plan.deployAction === 'stage',
}, 'Sentry source map writes differ from the approved action');
if (process.env.DEPLOY_VPS_FRONTEND !== undefined) {
  assert.equal(plan.vps.deployFrontend, process.env.DEPLOY_VPS_FRONTEND === 'true', 'VPS frontend selection differs from the approved plan');
}

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `worker_count=${plan.workerDeployments.length}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `frontend_worker_names=${JSON.stringify(plan.frontendWorkers.map(({ name }) => name))}\n`);
}
process.stdout.write(`Verified approved production plan for ${workerNames.length} D1 Workers and ${plan.frontendWorkers.length} frontend Workers.\n`);
