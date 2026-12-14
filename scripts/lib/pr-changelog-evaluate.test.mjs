/**
 * Validates PR changelog evaluation helpers.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseChangelogDeclaration } from './changelog-policy.mjs';
import { normalizePrBodyForChangelog } from './pr-changelog-evaluate.mjs';

test('normalizePrBodyForChangelog strips duplicate Cursor agent declarations', () => {
  const body = [
    '## Summary',
    '',
    'Changelog-Impact: hotfix',
    'Changelog-Reason: user-visible fix.',
    '',
    '<!-- CURSOR_AGENT_PR_BODY_BEGIN -->',
    'Changelog-Impact: hotfix',
    'Changelog-Reason: duplicate agent declaration.',
    '<!-- CURSOR_AGENT_PR_BODY_END -->',
  ].join('\n');

  assert.equal(parseChangelogDeclaration(body).ok, false);

  const normalized = normalizePrBodyForChangelog(body);
  assert.equal(parseChangelogDeclaration(normalized).ok, true);
  assert.equal(parseChangelogDeclaration(normalized).impact, 'hotfix');
});

test('normalizePrBodyForChangelog uses cursor agent body when declaration is only inside', () => {
  const body = [
    '<!-- CURSOR_AGENT_PR_BODY_BEGIN -->',
    'Changelog-Impact: beta',
    'Changelog-Reason: agent-only declaration.',
    '<!-- CURSOR_AGENT_PR_BODY_END -->',
  ].join('\n');

  const normalized = normalizePrBodyForChangelog(body);
  assert.equal(parseChangelogDeclaration(normalized).ok, true);
  assert.equal(parseChangelogDeclaration(normalized).impact, 'beta');
});