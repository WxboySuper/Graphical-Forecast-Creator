/**
 * Backport rules: which stable lines a merged main PR is labelled for, what the backport branch and PR
 * look like, and which changelog declaration it carries. Pure functions; git and gh live in scripts/backport.mjs.
 */

export const BACKPORT_LABEL = /^backport-(\d+)\.x$/;
const IMPACT_LINE = /^Changelog-Impact:\s*(beta|hotfix|none)\s*$/im;
const REASON_LINE = /^Changelog-Reason:\s*(\S.*)$/im;

/** Lines such as "2.x" named by backport-2.x labels, in label order and without duplicates. */
export const linesFromLabels = (labels) => [...new Set(labels.map((label) => BACKPORT_LABEL.exec(label)?.[1]).filter(Boolean))].map((major) => `${major}.x`);

export const stableBranchForLine = (line) => `stable/${line}`;

export const backportBranch = (sourcePr, line) => `backport/${sourcePr}-to-${line}`;

/** Conventional-commit titles keep their type, so the backport reads like the original. */
export const backportTitle = (title, sourcePr, line) => `${title.replace(/\s*\(#\d+\)\s*$/, '')} (backport #${sourcePr} to ${line})`;

/**
 * A backport has its own changelog entry in the stable lane, drafted by the changelog bot, unless the
 * source PR waived changelog impact, in which case the waiver and its reason carry over.
 */
export const backportChangelogDeclaration = (sourceBody = '') => {
  const impact = IMPACT_LINE.exec(sourceBody)?.[1]?.toLowerCase();
  const reason = REASON_LINE.exec(sourceBody)?.[1]?.trim();
  if (impact === 'none' && reason) return `Changelog-Impact: none\nChangelog-Reason: ${reason}`;
  return 'Changelog-Impact: hotfix';
};

export const backportBody = ({ sourcePr, sourceUrl, line, sourceBody, conflicts }) => {
  const conflictNote = conflicts.length
    ? `\n## Conflicts to resolve\n\nThis cherry-pick did not apply cleanly. The conflicted files are committed with conflict markers so CI stays red until they are resolved on this branch:\n\n${conflicts.map((file) => `- \`${file}\``).join('\n')}\n\nResolve them, push, and mark this PR ready. If \`${line}\` needs a different fix than \`main\`, rewrite the change here.\n`
    : '';
  return `## 🎯 Scope

**In scope:** the cherry-pick of [#${sourcePr}](${sourceUrl}) onto \`${stableBranchForLine(line)}\`, taken from the \`main\` merge commit, and its own stable-lane changelog entry.

**Out of scope:** any change beyond that source PR. Anything else goes in a separate PR or a GitHub issue, never in this PR. Check every review comment against this scope.

## ✅ Summary

Backport of #${sourcePr} to \`${stableBranchForLine(line)}\`. \`CHANGELOG.md\` is not part of the pick: this PR has its own stable-lane entry.
${conflictNote}
## 🔧 What changed and why

Same change as the source PR (${sourceUrl}), applied to the production line so it can ship in a minor release.

## 🧪 Testing and checks

CI on this branch is the authority. There is no staging environment, so test this exact branch before a stable release.

## 🔗 Follow-ups

None yet. Link issues for out-of-scope review comments as: Out of scope for this PR, tracked in #N.

## 📝 Changelog decision

${backportChangelogDeclaration(sourceBody)}

Backport of #${sourcePr}

Authored by: Maintenance | Backport workflow via GitHub Actions (automated, no model)
`;
};
