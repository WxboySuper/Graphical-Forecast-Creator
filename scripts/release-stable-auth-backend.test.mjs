import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

// Release | Stable runs the firebase path exactly as it did before the Clerk+D1 job existed. The Clerk+D1 deploy lives in
// its own reusable workflow (deploy-production-clerk-d1.yml) and the stable workflow only calls it, gated on clerk-d1.
// The firebase values below are frozen from the pre-change workflow.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readWorkflow = (name) => readFileSync(path.join(repoRoot, '.github/workflows', name), 'utf8').replaceAll('\r\n', '\n');

const source = readWorkflow('release-stable.yml');
const jobs = parse(source).jobs;
const deploySource = readWorkflow('deploy-production-clerk-d1.yml');
const deployWorkflow = parse(deploySource);
const deployJob = deployWorkflow.jobs.deploy;

const CLERK_GATE = "inputs.auth_backend == 'clerk-d1'";
const CALLED_WORKFLOW = './.github/workflows/deploy-production-clerk-d1.yml';
const stepNames = (job) => job.steps.map((step) => step.name);
const stepNamed = (job, name) => job.steps.find((step) => step.name === name);
const isClerkStep = (job, name) => String(stepNamed(job, name)?.if ?? '').includes(CLERK_GATE);

const FIREBASE_JOBS = ['resolve_line', 'final_changelog_audit', 'changelog_gate', 'release'];

test('the firebase jobs keep their needs and conditions exactly', () => {
  assert.equal(jobs.resolve_line.needs, undefined);
  assert.deepEqual(jobs.final_changelog_audit.needs, ['resolve_line']);
  assert.deepEqual(jobs.changelog_gate.needs, ['resolve_line', 'final_changelog_audit']);
  assert.equal(jobs.changelog_gate.if, 'always()');
  assert.deepEqual(jobs.release.needs, ['resolve_line', 'final_changelog_audit', 'changelog_gate']);
  assert.equal(jobs.release.if, undefined);
});

test('the firebase release steps keep their names, order and conditions', () => {
  assert.deepEqual(stepNames(jobs.release), [
    'Checkout release line',
    'Setup Node.js',
    'Resolve version and prepare release files',
    'Stop after dry run',
    'Create GitHub stable release',
  ]);
  assert.equal(stepNamed(jobs.release, 'Stop after dry run').if, 'inputs.dry_run');
  assert.equal(stepNamed(jobs.release, 'Create GitHub stable release').if, '${{ !inputs.dry_run }}');
});

test('the firebase publish step still publishes immediately to the same ref with the same environment', () => {
  const publish = stepNamed(jobs.release, 'Create GitHub stable release');
  assert.equal(publish.run, 'node scripts/create-github-release.mjs "${{ steps.version.outputs.version }}" "$RELEASE_TARGET"');
  assert.equal(publish.env.RELEASE_TARGET, '${{ inputs.auth_backend == \'clerk-d1\' && steps.version.outputs.source_sha || needs.resolve_line.outputs.ref }}');
  assert.equal(publish.env.RELEASE_DRAFT, '${{ inputs.auth_backend == \'clerk-d1\' && \'true\' || \'false\' }}');
  assert.equal(publish.env.GH_TOKEN, '${{ secrets.GH_PAT }}');
  assert.equal(publish.env.RELEASE_NOTES_MODE, 'changelog-and-prs');
  assert.equal(publish.env.CHANGELOG_LANE, 'stable-hotfix');
});

test('the clerk-d1 release is a draft pinned to the pushed commit, so the release job never publishes it', () => {
  const publish = stepNamed(jobs.release, 'Create GitHub stable release');
  assert.ok(publish.env.RELEASE_DRAFT.includes(CLERK_GATE), 'draft only for clerk-d1');
  assert.ok(publish.env.RELEASE_TARGET.includes("steps.version.outputs.source_sha"), 'clerk-d1 targets the pushed commit');
  assert.ok(publish.env.RELEASE_TARGET.includes('needs.resolve_line.outputs.ref'), 'firebase keeps the stable ref');
});

test('the firebase resolve_line job keeps its outputs and still resolves the backend before any push or tag', () => {
  assert.deepEqual(Object.keys(jobs.resolve_line.outputs).sort(), ['auth_backend', 'ref']);
  const beforeRelease = source.split('\n  release:\n')[0];
  assert.doesNotMatch(beforeRelease, /git push|git tag|gh release create/);
});

test('every job that is not part of the firebase path runs only for clerk-d1', () => {
  const added = Object.keys(jobs).filter((name) => !FIREBASE_JOBS.includes(name));
  assert.deepEqual(added, ['deploy_clerk_d1', 'publish_clerk_d1']);
  assert.ok(String(jobs.deploy_clerk_d1.if ?? '').includes(CLERK_GATE));
  assert.ok(String(jobs.publish_clerk_d1.if ?? '').includes(CLERK_GATE));
});

test('a clerk-d1 release is published only after its Clerk+D1 deploy succeeds', () => {
  const publishJob = jobs.publish_clerk_d1;
  assert.deepEqual(publishJob.needs, ['resolve_line', 'release', 'deploy_clerk_d1']);
  assert.match(publishJob.if, /!cancelled\(\)/);
  assert.ok(publishJob.if.includes(CLERK_GATE));
  assert.ok(publishJob.if.includes("needs.deploy_clerk_d1.result == 'success'"));
  assert.ok(publishJob.if.includes("needs.release.result == 'success'"));
  assert.ok(publishJob.if.includes('!inputs.dry_run'));
});

test('the clerk-d1 publish finalizes the draft with the GitHub token, so it does not start the firebase production deploy', () => {
  const finalize = stepNamed(jobs.publish_clerk_d1, 'Publish the draft stable release');
  assert.equal(finalize.run, 'node scripts/create-github-release.mjs finalize "${{ needs.release.outputs.version }}"');
  assert.equal(finalize.env.GH_TOKEN, '${{ github.token }}');
  assert.equal(jobs.publish_clerk_d1.permissions.contents, 'write');
});

test('the release job has no clerk-d1 steps, so the firebase release cannot be changed by the new input', () => {
  for (const name of stepNames(jobs.release)) assert.equal(isClerkStep(jobs.release, name), false, name);
});

test('the stable workflow calls the reusable Clerk+D1 deploy only after a published release, and never for dry runs', () => {
  const caller = jobs.deploy_clerk_d1;
  assert.equal(caller.uses, CALLED_WORKFLOW);
  assert.deepEqual(caller.needs, ['resolve_line', 'release']);
  assert.match(caller.if, /!cancelled\(\)/);
  assert.ok(caller.if.includes(CLERK_GATE));
  assert.ok(caller.if.includes('!inputs.dry_run'));
  assert.ok(caller.if.includes("needs.release.result == 'success'"));
  assert.deepEqual(caller.permissions, { contents: 'read' });
});

test('the caller passes the release version and the pushed commit to the deploy workflow', () => {
  const caller = jobs.deploy_clerk_d1;
  assert.equal(caller.with.version, '${{ needs.release.outputs.version }}');
  assert.equal(caller.with.source_sha, '${{ needs.release.outputs.source_sha }}');
  assert.equal(jobs.release.outputs.source_sha, '${{ steps.version.outputs.source_sha }}');
  assert.match(source, /echo "source_sha=\$\(git rev-parse HEAD\)" >> "\$GITHUB_OUTPUT"/);
});

test('the caller passes only the production secrets the deploy needs', () => {
  assert.deepEqual(Object.keys(jobs.deploy_clerk_d1.secrets).sort(), [
    'ADMIN_UID_ALLOWLIST',
    'CLOUDFLARE_ACCOUNT_ID',
    'CLOUDFLARE_API_TOKEN',
    'PRODUCTION_CLERK_PUBLISHABLE_KEY',
    'PRODUCTION_D1_DATABASE_ID',
    'PROD_STRIPE_WEBHOOK_SECRET',
    'SENTRY_AUTH_TOKEN',
    'SENTRY_ORG',
    'SENTRY_PROJECT',
    'STRIPE_PRICE_ANNUAL_STANDARD',
    'STRIPE_PRICE_MONTHLY',
    'STRIPE_SECRET_KEY',
    'VITE_SENTRY_DSN',
  ]);
});

test('the reusable deploy declares every secret its caller passes', () => {
  const declared = Object.keys(deployWorkflow.on.workflow_call.secrets).sort();
  assert.deepEqual(declared, Object.keys(jobs.deploy_clerk_d1.secrets).sort());
});

test('the release workflow itself never names the production-promote environment', () => {
  assert.doesNotMatch(source, /environment:/);
});

test('the reusable deploy is a workflow_call with version and source inputs, and gates on production-promote', () => {
  assert.ok(deployWorkflow.on.workflow_call, 'deploy-production-clerk-d1.yml must be a reusable workflow');
  assert.deepEqual(Object.keys(deployWorkflow.on.workflow_call.inputs).sort(), ['source_sha', 'version']);
  assert.equal(deployJob.environment, 'production-promote');
  assert.deepEqual(deployJob.permissions, { contents: 'read' });
  assert.equal(deployJob.concurrency.group, 'deploy-production-clerk-d1');
  assert.equal(deployJob.concurrency['cancel-in-progress'], false);
});

test('the deploy takes the D1 id from a secret and never commits one', () => {
  const prepare = stepNamed(deployJob, 'Require the production D1 database id');
  assert.equal(prepare.env.PRODUCTION_D1_DATABASE_ID, '${{ secrets.PRODUCTION_D1_DATABASE_ID }}');
  assert.doesNotMatch(deploySource, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
});

test('the deploy deploys only the production Clerk+D1 config, from a generated file', () => {
  const runs = deployJob.steps.map((step) => step.run ?? '').join('\n');
  assert.doesNotMatch(runs, /wrangler\.beta/);
  assert.doesNotMatch(runs, /wrangler\.production\.jsonc/);
  assert.match(runs, /node scripts\/prepare-production-clerk-d1-config\.mjs/);
  assert.match(runs, /--config cloudflare\/wrangler\.production\.clerk-d1\.generated\.jsonc/);
});

test('the deploy runs backup, then restore verification, then migrations, then deploy', () => {
  const runs = deployJob.steps.map((step) => step.run ?? '');
  const indexOf = (pattern) => runs.findIndex((run) => pattern.test(run));
  const backup = indexOf(/d1 export gfc-production --remote/);
  const migrate = indexOf(/d1 migrations apply gfc-production --remote/);
  const deploy = indexOf(/ deploy --config cloudflare\/wrangler\.production\.clerk-d1\.generated\.jsonc/);
  assert.ok(backup >= 0, 'the backup step must exist');
  const backupScript = runs[backup];
  const exportAt = backupScript.indexOf('d1 export');
  const readBackAt = backupScript.indexOf('r2 object get');
  const compareAt = backupScript.indexOf('cmp --silent');
  assert.ok(exportAt >= 0 && exportAt < readBackAt && readBackAt < compareAt, 'export, read back, then compare, in that order');
  assert.ok(migrate > backup, 'migrations must wait for the verified backup step');
  assert.ok(deploy > migrate, 'the Worker must deploy after migrations');
});

test('the deploy checks out the commit the release pushed, not a moving branch', () => {
  const checkout = deployJob.steps.find((step) => step.uses?.startsWith('actions/checkout'));
  assert.equal(checkout.with.ref, '${{ inputs.source_sha }}');
});

test('the deploy has a visible recovery hint on failure, like the beta deploy', () => {
  const hint = deployJob.steps.find((step) => step.if === 'failure()');
  assert.ok(hint, 'a failure() step must print the rollback and restore commands');
  assert.match(hint.run, /rollback --config cloudflare\/wrangler\.production\.clerk-d1\.generated\.jsonc/);
});

test('the deploy smoke-tests the live production site against the released version before it can succeed', () => {
  const names = deployJob.steps.map((step) => step.name);
  const deployAt = names.indexOf('Deploy the production Clerk+D1 Worker');
  const smokeAt = names.indexOf('Smoke test the live production Worker and API');
  assert.ok(deployAt >= 0, 'the Worker deploy step must exist');
  assert.ok(smokeAt > deployAt, 'the smoke test must run after the Worker deploy');
  const smoke = deployJob.steps[smokeAt];
  assert.match(smoke.run, /node scripts\/smoke-test-beta-site\.mjs/);
  // The origin comes from the deployed config, so an old Worker on another hostname cannot satisfy the check.
  assert.match(smoke.run, /wrangler\.production\.clerk-d1\.generated\.jsonc/);
  assert.doesNotMatch(smoke.run, /gfcweather\.com/);
  assert.equal(smoke.env.EXPECTED_VERSION, '${{ inputs.version }}');
  assert.equal(smoke.if, undefined, 'a failed smoke test must fail the job, so publish_clerk_d1 never runs');
  assert.equal(deployJob.steps.at(-1).if, 'failure()', 'the recovery hint stays the last step');
});

test('the smoke check reads the version the production build emits', () => {
  const viteConfig = readFileSync(path.join(repoRoot, 'vite.config.ts'), 'utf8');
  assert.match(viteConfig, /build', 'version\.json'/);
  assert.match(viteConfig, /version: pkg\.version/);
});

test('the production D1 backup dumps are git-ignored, so a checkout cannot commit production data', () => {
  for (const file of ['production-d1-backup.sql', 'production-d1-backup-verified.sql', 'beta-d1-backup.sql', 'beta-d1-backup-verified.sql']) {
    const result = spawnSync('git', ['check-ignore', '-q', file], { cwd: repoRoot });
    assert.equal(result.status, 0, `${file} must be git-ignored`);
  }
});

const buildStep = stepNamed(deployJob, 'Build the production frontend');

test('the production Clerk+D1 build targets production, not the local default', () => {
  assert.equal(buildStep.env.VITE_BUILD_TARGET, 'production');
  assert.equal(buildStep.env.PUBLIC_URL, undefined, 'the asset base comes from the routed hostname');
  assert.match(buildStep.run, /PUBLIC_URL="https:\/\/\$HOST" pnpm run build/);
});

test('the production Clerk+D1 build carries the beta frontend env with production values, by secret and var name', () => {
  assert.equal(buildStep.env.VITE_CLERK_PUBLISHABLE_KEY, '${{ secrets.PRODUCTION_CLERK_PUBLISHABLE_KEY }}');
  assert.equal(buildStep.env.VITE_SENTRY_DSN, '${{ secrets.VITE_SENTRY_DSN }}');
  assert.equal(buildStep.env.VITE_SENTRY_ENVIRONMENT, 'production');
  assert.equal(buildStep.env.VITE_MESOSCALE_WORKER_URL_PRODUCTION, '${{ vars.MESOSCALE_WORKER_URL }}');
  assert.equal(buildStep.env.SENTRY_AUTH_TOKEN, '${{ secrets.SENTRY_AUTH_TOKEN }}');
  assert.equal(buildStep.env.SENTRY_ORG, '${{ secrets.SENTRY_ORG }}');
  assert.equal(buildStep.env.SENTRY_PROJECT, '${{ secrets.SENTRY_PROJECT }}');
  assert.equal(buildStep.env.CI, 'false');
});

test('the production Clerk+D1 build selects Clerk explicitly, and the firebase production build never sets it', () => {
  assert.equal(buildStep.env.VITE_PRODUCTION_AUTH_BACKEND, 'clerk-d1');
  assert.doesNotMatch(readWorkflow('deploy-main-to-vps.yml'), /VITE_PRODUCTION_AUTH_BACKEND/);
});

test('the production Clerk+D1 build refuses to run without its publishable key, before the build', () => {
  const names = deployJob.steps.map((step) => step.name);
  const check = stepNamed(deployJob, 'Require the production Clerk publishable key');
  assert.ok(check, 'the publishable key check must exist');
  assert.equal(check.env.CLERK_PUBLISHABLE_KEY, '${{ secrets.PRODUCTION_CLERK_PUBLISHABLE_KEY }}');
  assert.ok(names.indexOf(check.name) < names.indexOf('Build the production frontend'));
});

test('the production Clerk+D1 deploy publishes source maps before the Worker deploy, like the beta deploy', () => {
  const names = deployJob.steps.map((step) => step.name);
  const publish = names.indexOf('Publish Sentry source maps');
  const verify = names.indexOf('Verify Sentry sourcemap publication');
  const deploy = names.indexOf('Deploy the production Clerk+D1 Worker');
  assert.ok(publish > names.indexOf('Build the production frontend'));
  assert.ok(verify > publish);
  assert.ok(deploy > verify);
  assert.match(stepNamed(deployJob, 'Publish Sentry source maps').run, /publish-sentry-sourcemaps\.mjs/);
});

test('the sign-in notice banner is off by default and only the repository variable turns it on', () => {
  const step = stepNamed(deployJob, 'Show the sign-in notice banner');
  assert.equal(step.if, "vars.PRODUCTION_SIGNIN_BANNER == 'true'");
  assert.equal(step.run, 'cp deploy/signin-notice-banner.json build/alert-banner.json');
  const names = stepNames(deployJob);
  assert.ok(names.indexOf(step.name) > names.indexOf('Build the production frontend'));
  assert.ok(names.indexOf(step.name) < names.indexOf('Deploy the production Clerk+D1 Worker'));
  const read = (file) => JSON.parse(readFileSync(path.join(repoRoot, file), 'utf8'));
  assert.equal(read('public/alert-banner.json').enabled, false);
  assert.equal(read('deploy/signin-notice-banner.json').enabled, true);
});
