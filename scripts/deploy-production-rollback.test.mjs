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
  assert.match(workerStep, /github\.event_name == 'release' \|\| inputs\.deploy_worker/);
  assert.ok(smokeStep, 'production Worker smoke step must exist');
  assert.match(smokeStep, /github\.event_name == 'release' \|\| inputs\.deploy_worker/);
});

test('production deploy updates the app before marketing and skips marketing on older refs', () => {
  const appDeploy = workflow.indexOf('- name: Deploy production Worker frontend');
  const marketingCheck = workflow.match(/- name: Check for marketing Worker support([\s\S]*?)(?=\n {6}- name:)/)?.[1];
  const marketingBuild = workflow.match(/- name: Build marketing artifact([\s\S]*?)(?=\n {6}- name:)/)?.[1];
  const marketingDeploy = workflow.match(/- name: Deploy marketing Worker([\s\S]*?)(?=\n {6}- name:)/)?.[1];

  assert.ok(appDeploy >= 0, 'app Worker deploy step must exist');
  assert.ok(marketingCheck?.includes('cloudflare/marketing-worker.mjs'));
  assert.ok(marketingCheck?.includes('cloudflare/wrangler.marketing.jsonc'));
  assert.ok(marketingBuild?.includes("pnpm run marketing:build"));
  assert.ok(marketingBuild?.includes("hashFiles('cloudflare/marketing-worker.mjs'"));
  assert.ok(marketingDeploy?.includes("steps.marketing.outputs.available == 'true'"));
  assert.ok(appDeploy < workflow.indexOf('- name: Deploy marketing Worker'), 'app Worker must deploy first');
});

test('production deploy publishes prebuilt Sentry maps only after approval and verifies them before deploy', () => {
  const buildStep = workflow.indexOf('- name: Build production app with hidden maps and no Sentry upload credentials');
  const stagingBuildStep = workflow.indexOf('- name: Build staging app artifact');
  const versionStep = workflow.indexOf('- name: Write production version and banner artifacts');
  const gateStep = workflow.indexOf('environment: production-promote');
  const publishStep = workflow.indexOf('- name: Publish Sentry source maps (production)');
  const verifyStep = workflow.indexOf('- name: Verify Sentry sourcemap publication (production)');

  assert.ok(buildStep >= 0);
  assert.ok(versionStep > buildStep);
  assert.ok(gateStep > versionStep);
  assert.ok(publishStep > gateStep);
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

test('staging accepts and validates short or historical padded stable tags', () => {
  const staging = readFileSync(new URL('../.github/workflows/deploy-staging.yml', import.meta.url), 'utf8');
  assert.ok(staging.includes('v[0-9]+(\\.[0-9]+(\\.[0-9]+)?)?)$'));
  assert.match(staging, /Verify selected stable tag matches package version[\s\S]*?stableTagMatchesVersion/);
  assert.match(staging, /if \[ -f scripts\/lib\/stable-release-tag\.mjs \][\s\S]*?test "v\$\{VERSION\}" = "\$DEPLOY_REF"/);
});
