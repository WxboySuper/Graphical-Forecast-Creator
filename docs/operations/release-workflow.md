# Release workflow

GFC has one integration branch and separate stable production lines:

- `main` is the next-major integration line. It is the normal PR target and has no branch-title restriction.
- `stable/X.x` is the production line for a flat major release family such as `stable/2.x`.
- `beta` is no longer an integration branch. It is retired after the cutover is complete.

Nothing deploys merely because a PR merges. Releases and deployments are intentional manual actions.

## Normal development

Open a PR from any suitable source branch into `main`, review it, pass CI, and merge it. Large next-major work can live on `main` even while production remains on a stable line.

The required changelog check asks every PR to declare exactly one decision:

```md
Changelog-Impact: beta
```

or:

```md
Changelog-Impact: hotfix
```

For changes with no public product impact:

```md
Changelog-Impact: none
Changelog-Reason: CI/tooling-only change.
```

The PR must change the matching lane in `CHANGELOG.md` when the impact is `beta` or `hotfix`:

- `### Next major / beta` for work landing on `main`.
- The stable-line hotfix lane for work landing on the current `stable/X.x` branch.

The check compares the lane before and after the PR. Merely touching the changelog or changing a different lane does not satisfy the gate.

For eligible same-repository PRs targeting `main` or `stable/X.x`, a `beta` or
`hotfix` decision is enough to request an automatic entry. The trusted
`pull_request_target` changelog workflow runs a bounded, read-only OpenCode draft
when the PR has not already changed `CHANGELOG.md`. OpenCode receives the PR
title, description, bounded diff, and read-only repository checkout. It returns one to four factual bullets;
deterministic code validates their format, section, size, selected lane, and
current PR head before adding them and pushing a normal commit to the PR branch.
The normal changelog policy then validates the generated entry. Setting `none`
with a reason skips generation. PRs from forks, oversized diffs,
inconclusive model results, stale revisions, or branch-protection push failures
still require a human-authored entry or a corrected decision.

The workflow runs as `pull_request_target` and checks out its scripts from the
repository default branch before checking out PR content. PR checkout credentials
are not persisted. The model receives no GitHub token and cannot edit files or
run commands. Trusted metadata-preparation and publisher steps use `GH_PAT`
only to update eligible PR metadata or authenticate fetch/push to the PR branch. Protected-branch rules, merges, releases, and
deployments remain outside this job. Editing the PR description also starts the
validation flow when a changelog declaration is added.

## Dependabot updates

The trusted changelog workflow prepares eligible Dependabot PR metadata. When it
pushes a changelog commit, the updated revision triggers the required CI checks.

1. The workflow identifies the dependency update.
2. It updates the PR description with a managed changelog declaration.
3. Runtime or security dependency changes receive a generated `Dependencies` entry in the correct changelog lane.
4. Tooling-only updates receive `Changelog-Impact: none` and an automated reason.
5. The workflow commits the changelog update to the PR branch, which triggers the required governance check on the new revision.

The automation is idempotent, so retries replace the managed declaration instead of adding duplicates.

## Beta releases

Beta is a release channel on `main`, not a branch. Use **Release | Beta** (`release-beta.yml`) for the full cut: OpenCode changelog audit, version and changelog promotion, GitHub prerelease, Cloudflare Workers deploy to `beta.gfcweather.com`, and smoke tests. See [releasing-beta.md](../releasing-beta.md) for UI, API, rollback, and secrets.

For redeploying an existing ref without a new version, use **Deploy beta to Cloudflare Workers**.

## Stable promotion

To promote the next-major line to production:

1. Click **Prepare Main Stable Promotion**. The default source is `main`, and `auto` reads the package version. The `production-promote` environment gates the workflow once.
2. Review and merge the generated promotion PR into `main`.
3. Click **Bootstrap Stable Release Line** to create `stable/X.x` at that exact approved main commit. The workflow opens a `GH_PAT`-authenticated PR that starts `main` at `(X+1).0.0-beta.1`; the promotion PR has already emptied the next-major changelog lane.
4. Run **Deploy Staging** from `main` against the exact stable line to be released. It runs lint, typecheck, unit/server/script/E2E tests, deploys the candidate to staging, smoke-checks the staged version and API, and uploads evidence bound to the full candidate SHA. Run **Release | Stable Readiness** with that stable line and staging run ID. This read-only check confirms the successful workflow/artifact, exact current stable SHA, matching package major, and absence of open `P0` or `Status: Blocked` issues; it creates no release or deployment. Then open **Release | Stable**, choose **Run workflow**, select `auto` or an explicit line such as `2.x`, and supply the same staging run ID. The release workflow repeats the readiness check and requires its staged SHA to match the final audited head. After all checks pass, the manually dispatched workflow publishes the public GitHub Release without a separate owner approval; production deployment remains protected by its own approval gate. If the branch still has a beta package version (for example `2.0.0-beta.16`), the workflow converts it to `2.0.0`. If the current stable tag already exists, it prepares the next minor. The workflow commits the version and changelog update to the stable branch before creating the release. Use `dry_run` to inspect the version decision without pushing or publishing.

The stable GitHub Release title and git tag use the concise flat label for new releases (`v2` for package version `2.0.0`, `v2.4` for `2.4.0`). Historical padded tags such as `v2.0.0` and `v2.3.0` remain valid and are never renamed. Package, runtime, and Sentry release versions remain padded SemVer; beta tags also remain padded (`v3.0.0-beta.N`). Release lookup, duplicate detection, previous-tag selection, staging, and production validation accept both historical padded and new short stable tags. GitHub's release event carries the tag itself, so its Discord webhook shows the same short label. The release starts with the curated changelog entry and may include GitHub's generated merged-PR notes. Publishing triggers the production workflow. For a live manifest action, it deploys the VPS API and `gfc-production` Cloudflare Worker frontend, then smoke-checks the production hostname and version marker. The VPS frontend is not deployed by default. After publication, the workflow dispatches the same changelog audit against the selected stable branch, such as `stable/2.x`; any corrective changelog update is proposed through a separate PR.

The stable branch is now the immutable production family. New work can continue on `main` without changing what production runs. Publishing triggers Deploy | Production. Before its production approval gate, that workflow resolves the selected stable branch or release tag to a full commit SHA, validates the version, runs lint, typechecks, unit/server/script/E2E tests, and builds the app, staging preview, and marketing site. It uploads run-scoped artifacts; the gated job checks out the same SHA and downloads those exact artifacts. The preflight build emits hidden source maps without Sentry upload credentials. Production credentials, Sentry map publication, remote manifest validation, deployment mutations, and post-deploy smoke remain after approval. Release | Stable is still manually dispatched and requires a successful final changelog audit; it does not publish automatically on merge.

## Production hotfixes

For an urgent production fix:

1. Create a `hotfix/*` branch from the current `stable/X.x` line.
2. Open a reviewed PR into that stable branch.
3. Add the fix to the current stable-line hotfix changelog lane.
4. Merge the hotfix PR after the required checks pass.
5. Run **Deploy Staging** against the merged `stable/N.x` head and verify the deployed version/API smoke checks. Use this run ID for the readiness check and stable release.
6. In Actions, open **Release | Stable**, choose **Run workflow**, and select the stable line. After the final changelog audit succeeds, publication triggers Deploy | Production; its preflight checks and builds run before the `production-promote` approval request.

The hotfix release uses the curated hotfix entry first, followed by the merged-PR traceability notes. Publishing it activates production deployment.

## Backports

`main` is the fast trunk and deploys to beta. Land every fix and feature on `main` first. To ship a change in a minor release of the current production line, add `backport-2.x` to its PR before or after merge. **Maintenance | Backport** opens `backport/<pr>-to-2.x` against `stable/2.x` and cherry-picks the main merge commit without `CHANGELOG.md`.

The backport PR uses `Changelog-Impact: hotfix` so the changelog bot drafts the stable-lane entry. If the source PR used `none`, the backport also uses `none` with the same `Changelog-Reason`. Foundations and refactors may be backported; the maintainer decides per PR whether a major feature should be.

If the cherry-pick conflicts, the workflow opens a draft PR labelled `backport-conflict` with the conflict markers committed on that branch. Resolve the conflicts there. To retry or handle an older PR, run **Maintenance | Backport** from Actions with the PR number and optional stable line.

A fix that only applies to production goes directly to `stable/X.x` as a `hotfix/*` PR and stays there. When a fix applies to both production and `main`, land it on `main` first and backport it. Do not put a fix on stable so it can be carried forward.

## Staging

**Deploy Staging** is a manual rehearsal of stable code before production. Its `auto` ref selects the highest `stable/N.x`; operators can also choose a new short flat stable tag (`v2.4`), a historical padded stable tag (`v2.3.0`), or a commit SHA. Tag inputs must match the padded `package.json` version after normalization. It never runs on ordinary pushes, merges, or release creation.

After the v2 cut, `main` is the v3 beta line. Beta tags use `3.0.0-beta.N`, and the counter restarts at 1 for each new base version. Production deployments accept stable branches or version tags only. The production release-published trigger is unchanged.

## Release-note audience

`CHANGELOG.md` is written for GFC users and is the source used for the website and social announcements.

GitHub Release notes are for people who want repository-level traceability:

| Release type | Primary notes | Additional notes |
| --- | --- | --- |
| Beta | Native merged-PR list | Link to curated changelog |
| Stable major | Curated changelog | Native merged-PR list |
| Stable hotfix | Curated hotfix entry | Short native merged-PR list |

The release script resolves the previous tag from the same release history, or accepts an operator-provided override. GitHub's generated notes therefore describe the exact release range rather than a time window.

## Manual workflows

| Workflow | Purpose |
| --- | --- |
| `release-beta.yml` | Version, release, build, and deploy a beta prerelease from `main` |
| `prepare-stable-promotion.yml` | Create a reviewed main promotion PR |
| `bootstrap-stable-release.yml` | Create the immutable `stable/X.x` branch from the approved main commit |
| `release-stable.yml` | Publish a stable or hotfix release after exact-candidate staging readiness and the final changelog audit |
| `stable-release-readiness.yml` | Read-only verification of the staged stable candidate and known blockers |
| `opencode-changelog-audit.yml` | Manually or weekly compare code changes with the Unreleased changelog and open a corrective PR when needed; manual runs can set `baseline_ref` to bound the range |
| `deploy-staging.yml` | Manually deploy a rehearsal ref |
| `deploy-main-to-vps.yml` | Deploy the production Worker frontend and VPS API, or manually deploy a selected stable ref; VPS frontend is an opt-in rollback path |
| `backport.yml` | Open a stable PR from a labelled merged `main` PR |

## Production Cloudflare cutover

Complete these owner-side steps before publishing the first v2 stable release, currently targeted for Saturday, 2026-11-21. This repo does not change DNS, Cloudflare account settings, Firebase, Stripe, Google OAuth, or Sentry.

1. In Cloudflare, confirm the `gfcweather.com` zone and DNS records cover `app.gfcweather.com`, the apex, and `www`. Confirm TLS for all three names.
2. Configure the `gfc-production` custom domain for `app.gfcweather.com`, and the `gfc-marketing` custom domains for `gfcweather.com` and `www.gfcweather.com`. Check [`cloudflare/wrangler.production.jsonc`](../../cloudflare/wrangler.production.jsonc) and [`cloudflare/wrangler.marketing.jsonc`](../../cloudflare/wrangler.marketing.jsonc). The marketing Worker sends `www` to the apex and legacy app routes to `app.gfcweather.com`.
3. In Firebase Authentication, add `app.gfcweather.com` to Authorized domains. Keep the apex and `www` entries during transition if existing sign-in callbacks still use them. Check the configured Firebase auth domain.
4. In Google OAuth, authorize the app origin `https://app.gfcweather.com` and the marketing origins `https://gfcweather.com` and `https://www.gfcweather.com` as needed. Keep the Firebase handler redirect URI authorized.
5. In Stripe, set checkout and billing portal return URLs to `https://app.gfcweather.com`. Verify webhook delivery still reaches the VPS API through the apex `/api/*` service binding or the configured legacy endpoint. Keep any old return URLs needed during transition.
6. Set production API `APP_BASE_URL=https://app.gfcweather.com`. Confirm `CORS_ALLOWED_ORIGINS` on the mesoscale Worker and `FEEDBACK_ALLOWED_ORIGINS` on the feedback Worker both include `https://app.gfcweather.com` and `https://gfcweather.com` during transition. The Express API has no browser CORS allowlist; browser API calls use the same-origin app Worker. The marketing Worker forwards apex `/api/*` through its `APP_WORKER` binding to `gfc-production`.
7. Add `app.gfcweather.com` and `gfcweather.com` to Sentry domain settings. Keep `https://telemetry.gfcweather.com` available for the app and marketing site.
8. Set GitHub Actions secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `PRODUCTION_WORKER_SHARED_SECRET`. The deploy workflow installs the same shared secret on the app Worker, marketing Worker, and VPS API. Do not copy secret values into the repo.
9. Rehearse the app and marketing Workers on non-production hosts with production build settings and a safe API target. Check app routes, pricing/updates pages, 404 handling, assets, caches, API status, sentry tunnel, Firebase sign-in, Stripe returns, webhooks, and version marker.
10. Install [`server/nginx-legacy-redirect.conf`](../../server/nginx-legacy-redirect.conf) on the VPS. Keep valid TLS for `gfc.weatherboysuper.com`. It sends old page requests to `app.gfcweather.com` and preserves `/api/*` and `/api/sentry-tunnel` for API traffic.
11. Run **Create Stable Release** from `stable/2.x`. The deploy workflow updates `gfc-production` before building and deploying `gfc-marketing`, then checks `https://app.gfcweather.com/version.json` and both public hosts.
12. Roll back the app Worker with `wrangler rollback --config cloudflare/wrangler.production.jsonc` and marketing with `wrangler rollback --config cloudflare/wrangler.marketing.jsonc`. To roll back the API, dispatch `deploy-main-to-vps.yml` with the previous stable tag and `deploy_action=live`. Older tags without marketing files skip marketing build/deploy steps. Serving a VPS frontend still requires an owner-side route change and disabling the nginx legacy redirect.
13. Verify the app hostname, apex `www` redirect, legacy app redirects with queries, apex API forwarding, auth callbacks, Stripe checkout/portal/webhooks, Sentry and telemetry events, marketing 404s and caching, and the API status route.

Open decisions before cutover:

- Confirm the legacy hostname will remain a stable VPS API origin after its page requests redirect. The app Worker still depends on that split behavior.
- Decide how timed `production-release.json` rollouts should activate the Worker. The VPS cron still promotes VPS symlinks only; it does not schedule Worker releases.
- Confirm whether Stripe webhooks target the legacy hostname or apex `/api/*`, and keep the selected endpoint working during the transition.
