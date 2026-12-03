import test from 'node:test';
import assert from 'node:assert/strict';
import { createChangelogAuditPrompt, createReachabilityEvidencePolicy } from './opencode-changelog-audit-prompt.mjs';

test('audit prompt distinguishes unreachable components from reachable user-facing changes', () => {
  const unregisteredComponentDiff = 'diff --git a/src/components/UnregisteredPanel.tsx b/src/components/UnregisteredPanel.tsx\n+export const UnregisteredPanel = () => <button aria-label="Expand panel" />;';
  const reachableRouteDiff = 'diff --git a/src/pages/ForecastWorkspace.tsx b/src/pages/ForecastWorkspace.tsx\n+import { DiscussionEditor } from "../components/DiscussionEditor";\n+<DiscussionEditor aria-label="Forecast discussion" />;';
  const prompt = createChangelogAuditPrompt({
    context: { targetRef: 'stable/2.x', laneHeading: '### Stable v2.x hotfixes', impact: 'hotfix', triggerReason: 'stable-pre-release' },
    index: 1,
    totalChunks: 1,
    changedFiles: 'src/components/UnregisteredPanel.tsx,src/pages/ForecastWorkspace.tsx',
    omittedSensitivePaths: '[]',
    commitsJson: '{"commits":[]}',
    chunk: { files: ['src/components/UnregisteredPanel.tsx', 'src/pages/ForecastWorkspace.tsx'], diff: `${unregisteredComponentDiff}\n${reachableRouteDiff}` },
    changelog: 'Existing changelog entry.',
  });

  assert.ok(prompt.includes(unregisteredComponentDiff));
  assert.ok(prompt.includes(reachableRouteDiff));
  assert.match(prompt, /Follow static and dynamic imports, routes and registries, feature-flag guards.*package\/build boundaries/);
  assert.match(prompt, /passing component test alone does not show that customers can reach it/);
  assert.match(prompt, /unreachable from shipped product entry points, do not describe it as a shipped user-facing change/);
  assert.match(prompt, /When evidence does show a reachable user-facing behavior change, keep it in scope and describe it accurately/);
  assert.match(prompt, /If the available evidence cannot establish reachability.*return inconclusive instead of guessing/);
  assert.ok(prompt.includes('Current changelog:\nExisting changelog entry.'));
});

test('reachability policy follows the target release channel', () => {
  assert.match(createReachabilityEvidencePolicy('stable/2.x'), /target stable release from an application entry point/);
  assert.match(createReachabilityEvidencePolicy('main'), /target beta release from an application entry point/);
  assert.match(createReachabilityEvidencePolicy('stable/2.x'), /feature-flag guards as configured for this release/);
});
