## 🎯 Scope

<!-- Required. Fill this in before you start the work. Every review comment (OCR included) is checked against this section. -->

**In scope:**

- 

**Out of scope:** <!-- What this PR deliberately does not cover. -->

- 

<!-- Work outside this scope goes in a separate PR or a GitHub issue. Never add it to this PR. -->

## ✅ Summary

<!-- State the key result first: what now works, or what is fixed. One to three sentences. -->

## 🔧 What changed and why

<!-- Short sections, lists, and tables where they help. Reference specific code (files, functions). Say what it affects. -->

- 

## 🧪 Testing and checks

<!-- What you ran and what happened: commands, test counts, browser checks for UI changes. Say what you did not run. -->

- [ ] Tests added/updated (if applicable)
- [ ] Build passes (`pnpm run build`)

## 🔗 Follow-ups

<!-- Link every issue opened for an out-of-scope review comment as: Out of scope for this PR, tracked in #N. Write "None" if there are none. -->

- 

## 📝 Changelog decision

<!-- Replace the placeholder with exactly one value. The required CI check blocks merging without it. -->

Changelog-Impact: [beta|hotfix|none]

<!-- beta means the Next major / beta lane; hotfix means the current stable-line lane. -->

<!-- Required for none. Remove unused lines. -->
Changelog-Reason:

## 📦 Backport

Should this ship in a minor release of the production line? Add the `backport-2.x` label if yes.

## 🚦 Feature exposure

<!-- Does this PR change feature exposure? If so, describe the target state change. -->

- [ ] This PR does not change feature exposure
- [ ] This PR changes feature exposure (describe below)

<!-- If exposure changes, list affected features and their new target states -->

## 🗑️ Temporary feature removal

<!-- Does this PR remove or plan to remove a temporary feature? If so, confirm removal metadata is updated. -->

- [ ] N/A: no temporary features affected
- [ ] Temporary feature removal included (a dev flag has a `removeBy` in `server/flags.json`; `pnpm flags` lists them)

## 👀 Review requests

- [ ] Server-backed feature changes reviewed by server owner
- [ ] Security-sensitive feature changes flagged for security review

<!-- Merge style: merge commit, never squash or rebase. Commit messages use Conventional Commits. -->

<!-- Last line of this description, replacing the placeholders. No "Generated with" line. -->

Authored by: <model ID> via <Claude Code | Codex CLI | OpenCode>
