import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluateStableReleaseReadiness } from './stable-release-readiness.mjs';

const sha = 'a'.repeat(40);
const line = 'stable/2.x';
const evidence = {
  schema: 1, source_ref: line, source_sha: sha, package_version: '2.4.0', run_id: '123',
  tests_passed: true, smoke_passed: true,
};
const run = {
  id: 123, path: '.github/workflows/deploy-staging.yml', event: 'workflow_dispatch',
  status: 'completed', conclusion: 'success', head_branch: 'main', default_branch: 'main',
};

test('readiness accepts successful staging evidence for the exact current stable candidate', () => {
  assert.deepEqual(evaluateStableReleaseReadiness({ line, stableSha: sha, evidence, run }), { ready: true, problems: [] });
});

test('readiness blocks stale, wrong-line, unverified, or failed staging evidence', () => {
  const result = evaluateStableReleaseReadiness({
    line,
    stableSha: 'b'.repeat(40),
    evidence: { ...evidence, source_ref: 'stable/3.x', package_version: '3.0.0' },
    run: { ...run, conclusion: 'failure' },
    blockers: [{ number: 44 }],
  });
  assert.equal(result.ready, false);
  assert.match(result.problems.join('\n'), /stable line has moved/);
  assert.match(result.problems.join('\n'), /staging evidence ref must be stable\/2\.x/);
  assert.match(result.problems.join('\n'), /completed successfully/);
  assert.match(result.problems.join('\n'), /release blocker/);
});

test('readiness rejects v3 beta evidence for a v2 stable release', () => {
  const result = evaluateStableReleaseReadiness({
    line,
    stableSha: sha,
    evidence: { ...evidence, source_ref: 'main', package_version: '3.0.0-beta.22' },
    run,
  });
  assert.equal(result.ready, false);
  assert.match(result.problems.join('\n'), /staged package version/);
  assert.match(result.problems.join('\n'), /staging evidence ref must be stable\/2\.x/);
});

test('staging evidence is emitted only after candidate tests and the deployed smoke check', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/deploy-staging.yml', import.meta.url), 'utf8');
  const e2e = workflow.indexOf('pnpm run test:e2e');
  const deploy = workflow.indexOf('- name: Deploy staging release');
  const smoke = workflow.indexOf('- name: Smoke test deployed staging candidate');
  const evidenceStepIndex = workflow.indexOf('- name: Write staging candidate evidence');
  const upload = workflow.indexOf('- name: Upload stable candidate evidence');
  assert.ok(e2e >= 0 && e2e < deploy && deploy < smoke && smoke < evidenceStepIndex && evidenceStepIndex < upload);
  assert.match(workflow, /permissions:\n[ ]{2}contents: read\n/);
  assert.doesNotMatch(workflow.slice(0, workflow.indexOf('jobs:')), /actions: write/);
  assert.match(workflow, /record_evidence:[\s\S]*?permissions:\n[ ]{6}actions: write/);
  assert.match(workflow, /record_evidence:[\s\S]*?timeout-minutes: 10/);
  assert.match(workflow, /record_evidence:[\s\S]*?if: needs\.deploy\.outputs\.releasable == 'true'/);
  assert.match(workflow, /Require trusted default-branch workflow definition/);
});

test('release requires the same staged SHA through the final audit and keeps readiness read-only', () => {
  const release = readFileSync(new URL('../../.github/workflows/release-stable.yml', import.meta.url), 'utf8');
  const readiness = readFileSync(new URL('../../.github/workflows/stable-release-readiness.yml', import.meta.url), 'utf8');
  assert.match(release, /staging_run_id:[\s\S]*?required: true/);
  assert.match(release, /STAGED_SHA:[\s\S]*?needs\.readiness\.outputs\.candidate_sha/);
  assert.match(release, /AUDITED_HEAD" != "\$STAGED_SHA/);
  const verifier = readFileSync(new URL('../verify-stable-release-readiness.mjs', import.meta.url), 'utf8');
  assert.match(verifier, /appendFileSync\(process\.env\.GITHUB_OUTPUT, `candidate_sha=\$\{stableSha\}/);
  assert.doesNotMatch(verifier, /git\/ref\/heads/);
  assert.match(readiness, /workflow_dispatch:[\s\S]*?staging_run_id:[\s\S]*?required: true/);
  assert.doesNotMatch(readiness, /contents: write|issues: write|create-github-release|workflow_dispatch: released/);
});
