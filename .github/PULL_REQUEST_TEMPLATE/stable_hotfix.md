## Stable production hotfix

**Scope:** what this hotfix covers and what it does not. Out-of-scope work goes in a separate PR or a GitHub issue, never in this PR. Check every review comment against this scope.

This PR targets a `stable/X.x` branch, the only line production sees. Backports opened by the backport workflow use the default template; this one is for a fix that only applies to production.

- [ ] I tested this exact branch or commit (there is no staging environment).
- [ ] I recorded what I tested in this PR.

You do not bump the version, edit `deploy/production-release.json`, or move the changelog lane here: the **Release | Stable** workflow infers the next version, updates the manifest and resets the stable changelog lane when you release. Add a changelog entry only if you want the note written now.

This production-only fix is not carried to `main`. If the fix also applies to `main`, merge it there first and use the `backport-2.x` label instead.

Changelog-Impact: hotfix

Last line of this description, no "Generated with" line: `Authored by: <model ID> via <harness>`
