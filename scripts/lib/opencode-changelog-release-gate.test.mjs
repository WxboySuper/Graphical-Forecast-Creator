import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateChangelogReleaseGate } from './opencode-changelog-release-gate.mjs';

const head = 'a'.repeat(40);

test('release gate accepts only a clean audit for a valid audited target revision', () => {
  assert.deepEqual(evaluateChangelogReleaseGate({
    auditResult: 'success', auditStatus: 'clean', targetRef: 'main', auditedHead: head,
  }), { ready: true, message: `Changelog is clean for main@${head}.` });
  for (const status of ['pr-opened', 'inconclusive', 'running', undefined]) {
    assert.equal(evaluateChangelogReleaseGate({
      auditResult: 'success', auditStatus: status, targetRef: 'main', auditedHead: head,
    }).ready, false);
  }
  assert.equal(evaluateChangelogReleaseGate({
    auditResult: 'failure', auditStatus: undefined, targetRef: 'main', auditedHead: head,
  }).ready, false);
  assert.equal(evaluateChangelogReleaseGate({
    auditResult: 'success', auditStatus: 'clean', targetRef: 'feature/test', auditedHead: head,
  }).ready, false);
  assert.equal(evaluateChangelogReleaseGate({
    auditResult: 'success', auditStatus: 'clean', targetRef: 'stable/1.6.x', auditedHead: 'stale',
  }).ready, false);
});

test('stable release requires a clean final audit; beta does not run one', () => {
  const stableWf = readFileSync(new URL('../../.github/workflows/release-stable.yml', import.meta.url), 'utf8');
  assert.match(stableWf, /final_changelog_audit:[\s\S]*?uses: \.\/\.github\/workflows\/opencode-changelog-audit\.yml/);
  assert.match(stableWf, /changelog_gate:[\s\S]*?require-opencode-changelog-clean\.mjs/);
  assert.match(stableWf, /AUDITED_HEAD:[\s\S]*?needs\.final_changelog_audit\.outputs\.head_sha/);
  assert.doesNotMatch(stableWf, /Dispatch post-release changelog audit/);
  assert.match(stableWf, /RELEASE_NOTES_MODE: changelog-and-prs/);
  assert.match(stableWf, /needs: \[resolve_line, final_changelog_audit, changelog_gate\]/);
  assert.match(stableWf, /Create GitHub stable release[\s\S]*?GH_TOKEN: \$\{\{ secrets\.GH_PAT \}\}/);
  assert.match(stableWf, /line:[\s\S]*?default: auto/);
  assert.match(stableWf, /dry_run:[\s\S]*?type: boolean/);
  assert.match(stableWf, /baseline_ref:[\s\S]*?default: '[0-9a-f]{40}'[\s\S]*?type: string/);
  assert.match(stableWf, /final_changelog_audit:[\s\S]*?baseline_ref: \$\{\{ inputs\.baseline_ref \}\}/);
  assert.doesNotMatch(stableWf, /environment: production-promote|production_approval/,
    'stable publication follows manual dispatch and a clean audit; deployment has its own gate');
  assert.match(stableWf, /final_changelog_audit:\s*\n\s+needs: \[resolve_line\]/);
  assert.match(stableWf, /stableReleaseTagForVersion/);
  assert.match(stableWf, /refs\/tags\/\$\{PADDED_TAG\}/);
  assert.match(stableWf, /selectPreviousStableTag/);
  assert.match(stableWf, /PREPARED_VERSION=\$\(awk[\s\S]*?selectPreviousStableTag\(\{ version: process\.argv\[1\]/);
  assert.doesNotMatch(stableWf, /confirmation:|RELEASE-STABLE|inputs\.ref/);
  const beta = readFileSync(new URL('../../.github/workflows/release-beta.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(beta, /final_changelog_audit|changelog_gate|opencode-changelog-audit/);
  // Betas list only the pull requests since the previous beta; the full v1.8 changelog is for the stable release.
  assert.match(beta, /RELEASE_NOTES_MODE: prs/);
  assert.doesNotMatch(beta, /RELEASE_NOTES_MODE: changelog/);
  assert.match(beta, /needs: \[version_gate, pre_build\]/);
});

test('beta release deploys through the shared Clerk+D1 workflow and never touches the VPS', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/release-beta.yml', import.meta.url), 'utf8');
  assert.match(workflow, /uses: \.\/\.github\/workflows\/deploy-beta-workers\.yml/);
  assert.match(workflow, /smoke-test-beta-site\.mjs/);
  assert.doesNotMatch(workflow, /gfc-beta-analytics|BETA_SSH|wrangler\.beta\.jsonc|deploy_api/);
});

test('reusable changelog audit exports status and audited head and reads target source with trusted tools', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/opencode-changelog-audit.yml', import.meta.url), 'utf8');
  assert.match(workflow, /workflow_call:[\s\S]*?outputs:[\s\S]*?status:[\s\S]*?jobs\.audit\.outputs\.status/);
  assert.match(workflow, /head_sha:[\s\S]*?jobs\.audit\.outputs\.head_sha/);
  assert.match(workflow, /path: target-source/);
  assert.match(workflow, /SOURCE_PATH: \$\{\{ github\.workspace \}\}\/target-source/);
  assert.match(workflow, /working-directory: target-source[\s\S]*?prepare-opencode-changelog-audit\.mjs/);
  assert.match(workflow, /stableTagsForLine\(\{ line, tags:/);
});
