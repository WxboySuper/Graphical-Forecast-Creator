import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

// Redeploy | Production ships the current stable branch without a new version. It must go through the same reusable
// deploy (and so the same approval gate) as a release, with the same secrets.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = (name) => parse(readFileSync(path.join(repoRoot, '.github/workflows', name), 'utf8'));

const redeploy = workflow('redeploy-production.yml');
const release = workflow('release-stable.yml');
const { resolve, deploy } = redeploy.jobs;
const script = resolve.steps.map((step) => step.run ?? '').join('\n');

test('it is started by hand only', () => {
  assert.deepEqual(Object.keys(redeploy.on), ['workflow_dispatch']);
});

test('it deploys through the same gated workflow as a release, with the same secrets', () => {
  assert.equal(deploy.uses, release.jobs.deploy_clerk_d1.uses);
  assert.deepEqual(deploy.secrets, release.jobs.deploy_clerk_d1.secrets);
  assert.equal(deploy.needs, 'resolve');
});

test('it ships only an already released version from a stable branch', () => {
  assert.match(script, /refs\/heads\/stable\//);
  // Releases are tagged flat (v3, v3.1), so the tag must come from the same helper the release uses.
  assert.match(script, /stableReleaseTagForVersion/);
  assert.match(script, /ls-remote --exit-code --tags origin "refs\/tags\/\$TAG"/);
  assert.equal(deploy.with.source_sha, '${{ github.sha }}');
  assert.equal(deploy.with.version, '${{ needs.resolve.outputs.version }}');
});
