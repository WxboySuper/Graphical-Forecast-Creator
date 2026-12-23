import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

// Release | Stable runs the firebase path exactly as it did before the Clerk+D1 steps existed. Every job and step that
// is new here must run only for auth_backend=clerk-d1. The firebase values below are frozen from the pre-change workflow.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(repoRoot, '.github/workflows/release-stable.yml'), 'utf8').replaceAll('\r\n', '\n');
const workflow = parse(source);
const jobs = workflow.jobs;

const CLERK_GATE = "inputs.auth_backend == 'clerk-d1'";
const stepNames = (job) => job.steps.map((step) => step.name);
const stepNamed = (job, name) => job.steps.find((step) => step.name === name);

const FIREBASE_JOBS = ['resolve_line', 'final_changelog_audit', 'changelog_gate', 'release'];

test('the firebase jobs keep their needs and conditions exactly', () => {
  assert.deepEqual(jobs.resolve_line.needs, undefined);
  assert.deepEqual(jobs.final_changelog_audit.needs, ['resolve_line']);
  assert.deepEqual(jobs.changelog_gate.needs, ['resolve_line', 'final_changelog_audit']);
  assert.equal(jobs.changelog_gate.if, 'always()');
  assert.deepEqual(jobs.release.needs, ['resolve_line', 'final_changelog_audit', 'changelog_gate']);
  assert.equal(jobs.release.if, undefined);
});

test('the firebase release steps keep their names, order and conditions', () => {
  assert.deepEqual(stepNames(jobs.release).filter((name) => !isClerkStep(jobs.release, name)), [
    'Checkout release line',
    'Setup Node.js',
    'Resolve version and prepare release files',
    'Stop after dry run',
    'Create GitHub stable release',
  ]);
  assert.equal(stepNamed(jobs.release, 'Stop after dry run').if, 'inputs.dry_run');
  assert.equal(stepNamed(jobs.release, 'Create GitHub stable release').if, '${{ !inputs.dry_run }}');
});

test('the firebase publish step still runs the same command with the same environment', () => {
  const publish = stepNamed(jobs.release, 'Create GitHub stable release');
  assert.equal(publish.run, 'node scripts/create-github-release.mjs "${{ steps.version.outputs.version }}" "$RELEASE_REF"');
  assert.equal(publish.env.GH_TOKEN, '${{ secrets.GH_PAT }}');
  assert.equal(publish.env.RELEASE_NOTES_MODE, 'changelog-and-prs');
  assert.equal(publish.env.CHANGELOG_LANE, 'stable-hotfix');
});

test('the firebase resolve_line job keeps its outputs and still resolves the backend before any push or tag', () => {
  assert.deepEqual(Object.keys(jobs.resolve_line.outputs).sort(), ['auth_backend', 'ref']);
  const beforeRelease = source.split('\n  release:\n')[0];
  assert.doesNotMatch(beforeRelease, /git push|git tag|gh release create/);
});

test('every job that is not part of the firebase path runs only for clerk-d1', () => {
  const added = Object.keys(jobs).filter((name) => !FIREBASE_JOBS.includes(name));
  assert.ok(added.length > 0, 'the Clerk+D1 deploy job should exist');
  for (const name of added) {
    assert.ok(String(jobs[name].if ?? '').includes(CLERK_GATE), `${name} must be gated on ${CLERK_GATE}`);
  }
});

test('every new step in the release job runs only for clerk-d1, and the firebase steps are untouched', () => {
  const firebaseSteps = new Set(['Checkout release line', 'Setup Node.js', 'Resolve version and prepare release files', 'Stop after dry run', 'Create GitHub stable release']);
  for (const step of jobs.release.steps) {
    if (firebaseSteps.has(step.name)) continue;
    assert.ok(String(step.if ?? '').includes(CLERK_GATE), `release step "${step.name}" must be gated on ${CLERK_GATE}`);
  }
});

test('the clerk-d1 job deploys only the production Clerk+D1 config, from a generated file', () => {
  const deploy = jobs.deploy_clerk_d1;
  assert.ok(deploy, 'deploy_clerk_d1 job must exist');
  assert.deepEqual(deploy.needs, ['resolve_line', 'release']);
  const runs = deploy.steps.map((step) => step.run ?? '').join('\n');
  assert.doesNotMatch(runs, /wrangler\.beta/);
  assert.doesNotMatch(runs, /wrangler\.production\.jsonc/);
  assert.match(runs, /node scripts\/prepare-production-clerk-d1-config\.mjs/);
  assert.match(runs, /--config cloudflare\/wrangler\.production\.clerk-d1\.generated\.jsonc/);
});

test('the clerk-d1 job takes the D1 id from a secret and never from the repository', () => {
  const deploy = jobs.deploy_clerk_d1;
  const prepare = stepNamed(deploy, 'Require the production D1 database id');
  assert.equal(prepare.env.PRODUCTION_D1_DATABASE_ID, '${{ secrets.PRODUCTION_D1_DATABASE_ID }}');
  assert.doesNotMatch(source, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
});

test('the clerk-d1 job runs backup, then restore verification, then migrations, then deploy', () => {
  const runs = jobs.deploy_clerk_d1.steps.map((step) => step.run ?? '');
  const indexOf = (pattern) => runs.findIndex((run) => pattern.test(run));
  const backup = indexOf(/d1 export gfc-production --remote/);
  const migrate = indexOf(/d1 migrations apply gfc-production --remote/);
  const deploy = indexOf(/ deploy --config cloudflare\/wrangler\.production\.clerk-d1\.generated\.jsonc/);
  const backupScript = runs[backup];
  assert.ok(backup >= 0, 'the backup step must exist');
  const exportAt = backupScript.indexOf('d1 export');
  const readBackAt = backupScript.indexOf('r2 object get');
  const compareAt = backupScript.indexOf('cmp --silent');
  assert.ok(exportAt >= 0 && exportAt < readBackAt && readBackAt < compareAt, 'export, read back, then compare, in that order');
  assert.ok(migrate > backup, 'migrations must wait for the verified backup step');
  assert.ok(deploy > migrate, 'the Worker must deploy after migrations');
});

test('the clerk-d1 job runs in the production-promote environment and only reads the repository', () => {
  const deploy = jobs.deploy_clerk_d1;
  assert.equal(deploy.environment, 'production-promote');
  assert.deepEqual(deploy.permissions, { contents: 'read' });
  assert.equal(deploy.if.includes('!inputs.dry_run'), true);
});

test('the clerk-d1 job checks out the commit the release job pushed, not a moving branch', () => {
  const checkout = jobs.deploy_clerk_d1.steps.find((step) => step.uses?.startsWith('actions/checkout'));
  assert.equal(checkout.with.ref, '${{ needs.release.outputs.source_sha }}');
  assert.match(source, /echo "source_sha=\$\(git rev-parse HEAD\)" >> "\$GITHUB_OUTPUT"/);
  assert.equal(jobs.release.outputs.source_sha, '${{ steps.version.outputs.source_sha }}');
});

test('the clerk-d1 job has a visible rollback hint on failure, like the beta deploy', () => {
  const hint = jobs.deploy_clerk_d1.steps.find((step) => step.if === 'failure()');
  assert.ok(hint, 'a failure() step must print the rollback and restore commands');
  assert.match(hint.run, /rollback --config cloudflare\/wrangler\.production\.clerk-d1\.generated\.jsonc/);
});

function isClerkStep(job, name) {
  const step = job.steps.find((candidate) => candidate.name === name);
  return String(step?.if ?? '').includes(CLERK_GATE);
}
