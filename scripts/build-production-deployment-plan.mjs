import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stableReleaseTagForVersion } from './lib/stable-release-tag.mjs';
import { buildProductionDeploymentPlan, formatProductionDeploymentPlan } from './lib/production-deployment-plan.mjs';
import { planWorkerDeployments } from './select-cloudflare-workers.mjs';

const manifest = JSON.parse(readFileSync(new URL('../cloudflare/workers.json', import.meta.url), 'utf8'));
const sourceSha = process.env.SOURCE_SHA;
const sourceRef = process.env.SOURCE_REF;
const appVersion = process.env.APP_VERSION;
const deployAction = process.env.DEPLOY_ACTION;
const baselineStatePath = process.env.BASELINE_STATE_FILE;
const outputDirectory = process.env.PLAN_OUTPUT_DIR || 'production-plan';
assert.ok(sourceSha && sourceRef && appVersion && deployAction && baselineStatePath, 'Source, action, and baseline inputs are required');

const baselineState = JSON.parse(readFileSync(baselineStatePath, 'utf8'));
const deployEnabled = process.env.DEPLOY_WORKERS === 'true' && deployAction === 'live';
const workerSelection = deployEnabled ? process.env.WORKER_SELECTION || 'changed' : 'disabled';
const selectedDeployments = planWorkerDeployments('production', baselineState, sourceSha, workerSelection);
const releaseTag = process.env.RELEASE_TAG || stableReleaseTagForVersion(appVersion);
const plan = buildProductionDeploymentPlan({
  manifest,
  sourceRef,
  sourceSha,
  appVersion,
  releaseTag,
  deployAction,
  selectedDeployments,
  workerFrontendsEnabled: process.env.WORKER_FRONTENDS_ENABLED === 'true',
  marketingAvailable: process.env.MARKETING_AVAILABLE === 'true',
  deployVpsFrontend: process.env.DEPLOY_VPS_FRONTEND === 'true',
  baselineState,
  scope: process.env.PLAN_SCOPE || 'full',
});

mkdirSync(outputDirectory, { recursive: true });
writeFileSync(`${outputDirectory}/plan.json`, `${JSON.stringify(plan, null, 2)}\n`);
writeFileSync(`${outputDirectory}/worker-state.json`, `${JSON.stringify(baselineState, null, 2)}\n`);
const summary = formatProductionDeploymentPlan(plan);
writeFileSync(`${outputDirectory}/plan.md`, `${summary}\n`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `worker_count=${plan.workerDeployments.length}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `frontend_worker_names=${JSON.stringify(plan.frontendWorkers.map(({ name }) => name))}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `release_tag=${plan.source.releaseTag}\n`);
}
