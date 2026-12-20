import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/deploy-main-to-vps.yml', import.meta.url), 'utf8');

test('manual rollback to a pre-Worker tag can write the version marker without Worker scripts', () => {
  assert.match(workflow, /Write production version and banner artifacts[\s\S]*?if \[ -f scripts\/write-version\.mjs \]; then[\s\S]*?else\s+node -e [^\n]*build\/version\.json/);
});

test('manual rollback to a pre-Worker tag skips Worker-only alert generation and deployment', () => {
  const alertStep = workflow.match(/- name: Write production version and banner artifacts([\s\S]*?)(?=\n {6}- name:)/)?.[1];
  const workerStep = workflow.match(/- name: Deploy production Worker frontend([\s\S]*?)(?=\n {6}- name:)/)?.[1];
  const smokeStep = workflow.match(/- name: Smoke test production application Worker and API([\s\S]*?)(?=\n\s*$)/)?.[1];

  assert.ok(alertStep, 'production alert step must exist');
  assert.match(alertStep, /if \[ -f scripts\/write-derived-alert-banner\.mjs \]; then/);
  assert.ok(workerStep, 'production Worker deploy step must exist');
  assert.match(workerStep, /steps\.plan_verify\.outcome == 'success' && contains\(fromJSON\(steps\.plan_verify\.outputs\.frontend_worker_names \|\| '\[\]'\), 'gfc-production'\)/);
  assert.ok(smokeStep, 'production Worker smoke step must exist');
  assert.match(smokeStep, /steps\.plan_verify\.outcome == 'success' && contains\(fromJSON\(steps\.plan_verify\.outputs\.frontend_worker_names \|\| '\[\]'\), 'gfc-production'\)/);
});

test('production deploy updates the app before marketing and skips marketing on older refs', () => {
  const appDeploy = workflow.indexOf('- name: Deploy production Worker frontend');
  const marketingBuild = workflow.match(/- name: Build marketing artifact([\s\S]*?)(?=\n {6}- name:)/)?.[1];
  const marketingDeploy = workflow.match(/- name: Deploy marketing Worker([\s\S]*?)(?=\n {6}- name:)/)?.[1];

  assert.ok(appDeploy >= 0, 'app Worker deploy step must exist');
  assert.ok(marketingBuild?.includes("pnpm run marketing:build"));
  assert.ok(marketingBuild?.includes("hashFiles('cloudflare/marketing-worker.mjs'"));
  assert.ok(marketingDeploy?.includes("steps.plan_verify.outcome == 'success' && contains(fromJSON(steps.plan_verify.outputs.frontend_worker_names || '[]'), 'gfc-marketing')"));
  assert.ok(appDeploy < workflow.indexOf('- name: Deploy marketing Worker'), 'app Worker must deploy first');
});

test('production deploy publishes prebuilt Sentry maps only after approval and verifies them before deploy', () => {
  const buildStep = workflow.indexOf('- name: Build production app with hidden maps and no Sentry upload credentials');
  const stagingBuildStep = workflow.indexOf('- name: Build staging app artifact');
  const versionStep = workflow.indexOf('- name: Write production version and banner artifacts');
  const deployJob = workflow.indexOf('\n  deploy:');
  const publishStep = workflow.indexOf('- name: Publish Sentry source maps (production)');
  const verifyStep = workflow.indexOf('- name: Verify Sentry sourcemap publication (production)');

  assert.ok(buildStep >= 0);
  assert.ok(versionStep > buildStep);
  assert.ok(deployJob > versionStep);
  assert.match(workflow.slice(deployJob), /environment: production-promote/);
  assert.ok(publishStep > deployJob);
  const sharedWorkers = readFileSync(new URL('../.github/workflows/deploy-workers.yml', import.meta.url), 'utf8');
  assert.match(sharedWorkers, /environment: production-promote/);
  assert.ok(verifyStep > publishStep);
  assert.match(workflow.slice(buildStep, versionStep), /VITE_SENTRY_SOURCEMAPS: 'true'/);
  const productionBuild = workflow.slice(buildStep, versionStep);
  const stagingBuild = workflow.slice(stagingBuildStep, workflow.indexOf('- name: Build marketing artifact'));
  for (const key of ['SENTRY_AUTH_TOKEN', 'SENTRY_ORG', 'SENTRY_PROJECT']) {
    assert.equal((productionBuild.match(new RegExp(`${key}: 'preflight-no-upload'`, 'g')) ?? []).length, 1);
    assert.equal((stagingBuild.match(new RegExp(`${key}: 'preflight-no-upload'`, 'g')) ?? []).length, 1);
  }
  assert.doesNotMatch(productionBuild + stagingBuild, /\$\{\{\s*secrets\.(?:SENTRY_AUTH_TOKEN|SENTRY_ORG|SENTRY_PROJECT)/);
  assert.match(workflow, /node scripts\/publish-sentry-sourcemaps\.mjs/);
  assert.match(workflow, /script not present on this ref/);
});

test('production dispatch accepts flat stable branches and short or padded stable tags', () => {
  const refValidation = workflow.split('\n').find((line) => line.includes('GHA_INPUT_REF') && line.includes('grep -Eq'));
  const pattern = refValidation?.match(/grep -Eq '([^']+)'/)?.[1];
  assert.ok(pattern, 'production ref validation pattern must exist');
  /** Check that the dispatch input only accepts supported stable refs. */
  const accepts = (ref) => new RegExp(pattern).test(ref);

  assert.equal(accepts('stable/2.x'), true);
  assert.equal(accepts('stable/2.1.x'), true);
  assert.equal(accepts('v2'), true);
  assert.equal(accepts('v2.4'), true);
  assert.equal(accepts('v2.0.0'), true);
  assert.equal(accepts('v2.0.0-beta.16'), false);
  assert.match(workflow, /stableTagMatchesVersion/);
  assert.match(workflow, /if \[ -f scripts\/lib\/stable-release-tag\.mjs \][\s\S]*?test "v\$\{RAW\}" = "\$TAG"/);
});

test('production artifact upload keeps hidden files such as marketing/dist/.well-known/security.txt', () => {
  const upload = workflow.match(/- name: Upload artifacts from exact source SHA([\s\S]*?)(?=\n {6}- name:|\n {2}[a-z-]+:\n)/)?.[1] ?? '';
  assert.ok(upload, 'upload step not found');
  assert.match(upload, /include-hidden-files: true/, 'hashed hidden files must be uploaded or the deploy verification fails');
});
