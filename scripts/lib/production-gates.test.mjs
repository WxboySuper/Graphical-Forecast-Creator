/** Production deployments must show and gate the exact Stage A plan once per run. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const workflow = (name) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

test('the production caller guards its workflow ref and gates deploy secrets after Stage A', () => {
  const deploy = workflow('deploy-main-to-vps.yml');
  const guard = deploy.split('\n  preflight:\n')[0];
  const preflight = deploy.split('\n  deploy:\n')[0];
  const stageC = deploy.split('\n  deploy:\n')[1];

  assert.match(deploy, /^run-name: "Production deployment \| target=production"$/m);
  assert.doesNotMatch(deploy.split('\npermissions:')[0], /\$\{\{[^}]*inputs\.ref/);
  assert.match(guard, /^ {2}validate_workflow_ref:/m);
  assert.match(guard, /ref: refs\/heads\/main[\s\S]*?path: \.trusted-validator[\s\S]*?validate-production-workflow-ref\.mjs/);
  assert.match(guard, /run: node \.trusted-validator\/scripts\/validate-production-workflow-ref\.mjs/);
  assert.doesNotMatch(guard, /secrets\./);
  assert.match(preflight, /needs: \[validate_workflow_ref\]/);
  assert.match(preflight, /pnpm run test:all/);
  assert.match(preflight, /pnpm run lint/);
  assert.match(preflight, /pnpm run typecheck/);
  assert.match(preflight, /Build and publish the Stage A deployment plan/);
  assert.match(preflight, /build-production-deployment-plan\.mjs/);
  assert.match(preflight, /release_tag: \$\{\{ steps\.plan\.outputs\.release_tag \}\}/);
  assert.match(readFileSync(new URL('../build-production-deployment-plan.mjs', import.meta.url), 'utf8'), /GITHUB_STEP_SUMMARY/);
  assert.match(preflight, /production-plan\//);
  assert.match(preflight, /actions: write[\s\S]*?actions\/upload-artifact@[0-9a-f]{40}/);
  assert.match(preflight, /node \.worker-tools\/scripts\/load-production-worker-state\.mjs production-plan\/worker-state\.json/);
  assert.doesNotMatch(preflight, /DEPLOY_RUN_IDS|printf '\{\}\\n' > "\$STATE_FILE"/);
  assert.doesNotMatch(preflight, /CLOUDFLARE_API_TOKEN|PROD_SSH_KEY|PRODUCTION_WORKER_SHARED_SECRET|SENTRY_AUTH_TOKEN: \$\{\{\s*secrets/);
  assert.equal((deploy.match(/environment: production-promote/g) ?? []).length, 1);
  assert.match(stageC, /needs: \[validate_workflow_ref, preflight\]/);
  assert.match(stageC, /environment: production-promote/);
  assert.match(stageC, /permissions:[\s\S]*?actions: write/);
  assert.match(stageC, /Verify the approved Stage A plan/);
  assert.match(stageC, /Refresh Worker deployment state after approval[\s\S]*?load-production-worker-state\.mjs production-plan\/current-state\/worker-state\.json[\s\S]*?Verify the approved Stage A plan[\s\S]*?BASELINE_STATE_FILE: production-plan\/current-state\/worker-state\.json/);
  assert.match(readFileSync(new URL('./production-deployment-plan-verifier.mjs', import.meta.url), 'utf8'), /assert\.deepEqual\(plan\.workerBaselines, baselineState/);
  assert.match(stageC, /RESOLVED_ACTION=\$\(DEPLOY_ACTION="\$REQUESTED_DEPLOY_ACTION" node \.worker-tools\/scripts\/resolve-production-deploy-action\.mjs\)/);
  assert.match(stageC, /\[ "\$RESOLVED_ACTION" != "\$DEPLOY_ACTION" \]/);
  assert.match(stageC, /APP_VERSION: \$\{\{ needs\.preflight\.outputs\.app_version \}\}/);
  assert.match(stageC, /BASELINE_STATE_FILE: production-plan\/current-state\/worker-state\.json/);
  assert.match(stageC, /Validate verified deployment selection outputs[\s\S]*?WORKER_COUNT: \$\{\{ steps\.plan_verify\.outputs\.worker_count \}\}/);
  assert.match(stageC, /node \.worker-tools\/scripts\/load-production-worker-state\.mjs production-plan\/current-state\/worker-state\.json/);
  assert.match(stageC, /if: steps\.plan_verify\.outcome == 'success' && steps\.plan_verify\.outputs\.worker_count != '0'/);
  assert.match(preflight, /STABLE="\$RAW"/);
  assert.doesNotMatch(deploy, /derive-stable-version\.mjs/);
  assert.match(stageC, /deploy-production-workers\.mjs/);
  assert.match(stageC, /steps\.plan_verify\.outcome == 'success' && contains\(fromJSON\(steps\.plan_verify\.outputs\.frontend_worker_names \|\| '\[\]'\)/);
  assert.match(stageC, /Install production deployment dependencies[\s\S]*?pnpm install --frozen-lockfile/);
  assert.doesNotMatch(stageC, /select-cloudflare-workers\.mjs/);
  assert.doesNotMatch(stageC, /pnpm run build|pnpm run test:all|pnpm run typecheck/);
  assert.doesNotMatch(deploy, /uses: \.\/\.github\/workflows\/deploy-workers\.yml/);
});

test('standalone production Worker deployments plan before the approval and consume that artifact', () => {
  const shared = workflow('deploy-workers.yml');
  assert.ok(shared.includes('\n  plan_production:\n'), 'plan_production job must exist');
  assert.ok(shared.includes('\n  deploy_production:\n'), 'deploy_production job must exist');
  const planner = shared.split('\n  plan_production:\n')[1].split('\n  deploy_production:\n')[0];
  const deploy = shared.split('\n  deploy_production:\n')[1];

  assert.match(planner, /Build and publish the Stage A deployment plan/);
  assert.match(planner, /PLAN_SCOPE: workers-only/);
  assert.match(planner, /app_version: \$\{\{ steps\.version\.outputs\.raw \}\}/);
  assert.match(planner, /\.worker-tools\/scripts\/read-package-version\.mjs package\.json/);
  assert.match(planner, /actions: write/);
  assert.match(planner, /build-production-deployment-plan\.mjs/);
  assert.match(planner, /actions\/upload-artifact@[0-9a-f]{40}/);
  assert.match(deploy, /needs: \[validate_workflow_ref, validate_production_source, plan_production\]/);
  assert.match(deploy, /environment: production-promote/);
  assert.match(deploy, /Download Stage A plan/);
  assert.match(deploy, /Refresh Worker deployment state after approval[\s\S]*?production-plan\/current-state\/worker-state\.json/);
  assert.match(deploy, /permissions:[\s\S]*?actions: write/);
  assert.match(deploy, /verify-production-deployment-plan\.mjs/);
  assert.match(deploy, /BASELINE_STATE_FILE: production-plan\/current-state\/worker-state\.json/);
  assert.match(deploy, /RELEASE_TAG: \$\{\{ needs\.plan_production\.outputs\.release_tag \}\}/);
  assert.match(deploy, /deploy-production-workers\.mjs/);
  assert.doesNotMatch(deploy, /Find changed production Workers|select-cloudflare-workers\.mjs/);
  assert.match(deploy, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/);
  assert.match(shared, /inputs\.target == 'production' && 'deploy-production'/);
  assert.match(workflow('deploy-main-to-vps.yml'), /group: deploy-production/);
  assert.equal((shared.match(/environment: production-promote/g) ?? []).length, 1);
});

test('production workflow refs are guarded, beta stays ungated, and stable maintenance keeps a separate environment', () => {
  const shared = workflow('deploy-workers.yml');
  const beta = shared.split('\n  deploy_beta:\n')[1].split('\n  validate_production_source:\n')[0];
  const releaseBeta = workflow('release-beta.yml');
  const betaCaller = releaseBeta.match(/\n {2}deploy:\n([\s\S]*?)(?=\n {2}[a-z_]+:|\s*$)/)?.[1] ?? '';
  const refGuard = readFileSync(new URL('../validate-production-workflow-ref.mjs', import.meta.url), 'utf8');

  assert.match(shared, /^run-name: "Cloudflare Worker deployment"$/m);
  assert.doesNotMatch(shared.split('\npermissions:')[0], /\$\{\{[^}]*inputs\.ref/);
  const guard = shared.split('\n  deploy_beta:\n')[0];
  assert.match(guard, /ref: refs\/heads\/main[\s\S]*?path: \.trusted-validator[\s\S]*?validate-production-workflow-ref\.mjs/);
  assert.match(guard, /run: node \.trusted-validator\/scripts\/validate-production-workflow-ref\.mjs/);
  assert.match(beta, /needs: \[validate_workflow_ref\]/);
  assert.match(beta, /permissions:[\s\S]*?actions: read/);
  assert.match(shared, /deploy_mesoscale_worker:[\s\S]*?needs: \[validate_workflow_ref\]/);
  assert.doesNotMatch(beta, /environment: production-promote/);
  assert.doesNotMatch(shared.split('\n  deploy_production:\n')[1], /approve_production/);
  assert.match(betaCaller, /actions: write/);
  assert.match(betaCaller, /target: beta/);
  assert.match(refGuard, /stableBranchPattern/);
  assert.match(refGuard, /stableTagPattern/);
  assert.match(workflow('prepare-stable-promotion.yml'), /environment: stable-branch-admin/);
  assert.match(workflow('bootstrap-stable-release.yml'), /environment: stable-branch-admin/);
});

test('the approved plan pins source, release tag, watched paths, migrations, and deployment actions', () => {
  const planBuilder = readFileSync(new URL('../build-production-deployment-plan.mjs', import.meta.url), 'utf8');
  const planLibrary = readFileSync(new URL('./production-deployment-plan.mjs', import.meta.url), 'utf8');
  const planVerifier = readFileSync(new URL('./production-deployment-plan-verifier.mjs', import.meta.url), 'utf8');
  const deployScript = readFileSync(new URL('../deploy-production-workers.mjs', import.meta.url), 'utf8');
  const selector = readFileSync(new URL('../select-cloudflare-workers.mjs', import.meta.url), 'utf8');
  const workers = JSON.parse(readFileSync(new URL('../../cloudflare/workers.json', import.meta.url), 'utf8'));

  assert.match(planBuilder, /planWorkerDeployments\('production'/);
  assert.match(planLibrary, /watchPaths/);
  assert.match(planLibrary, /migrationFiles/);
  assert.match(planLibrary, /releaseTag/);
  assert.match(planLibrary, /d1MigrationNote/);
  assert.match(planVerifier, /verifyProductionDeploymentPlan/);
  assert.match(deployScript, /verifyProductionDeploymentPlan/);
  assert.match(deployScript, /d1', 'migrations', 'apply'/);
  assert.match(deployScript, /r2', 'object', 'put'/);
  assert.match(deployScript, /r2', 'object', 'get'/);
  assert.match(selector, /planWorkerDeployments/);
  assert.equal(workers.workers.find(({ name }) => name === 'gfc-feedback').migrationsDir, 'cloudflare/feedback/migrations');
  assert.equal(workers.workers.find(({ name }) => name === 'gfc-telemetry').migrationsDir, 'cloudflare/telemetry/migrations');
});

test('stable release checks and GitHub release creation remain ahead of the deployment workflow', () => {
  const release = workflow('release-stable.yml');
  assert.match(release, /final_changelog_audit:[\s\S]*?opencode-changelog-audit\.yml/);
  assert.match(release, /changelog_gate:[\s\S]*?require-opencode-changelog-clean\.mjs/);
  assert.match(release, /Create GitHub stable release/);
  assert.doesNotMatch(release, /environment: production-promote/);
});
