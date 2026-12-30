# Release and deploy operations

Beta releases and beta deploys may be started without asking. Ask the owner before running a production release or deploy workflow. The production deploy that follows the release waits for the owner's approval in GitHub; never approve or bypass it. There is no staging environment. Procedures here are condensed; authoritative detail is in the linked docs.

## Model

- `main` = fast trunk and beta source. `stable/2.x` = v2 production. Beta = prerelease cut from `main` (not a branch). Merging deploys nothing.
- Targets: `local`, `beta` (`beta.gfcweather.com`, Cloudflare Worker `gfc-beta` with Clerk+D1), `production` (`app.gfcweather.com`, Cloudflare Worker `gfc-production` + VPS API at `/opt/gfc-analytics`). The apex and `www` hostnames serve the separate `gfc-marketing` Worker.
- Old docs/comments may say `beta-gfc.weatherboysuper.com`; the Cloudflare config uses `beta.gfcweather.com`.
- Every beta deploy uses the Clerk+D1 backend (`cloudflare/wrangler.beta.clerk-d1.jsonc` and `cloudflare/beta-clerk-d1-worker.mjs`). There is no switch back to the Firebase/VPS beta. `release-beta.yml` calls `deploy-workers.yml` for beta releases. Production stays on Firebase and `gfc-production`.

## Public health checks

Better Stack's free plan has ten HTTP monitors and ten heartbeats. Keep the ten HTTP slots below for service checks. The ops monitor polls one aggregate endpoint so the scheduler and both ingest workflows can each report success without sharing one Better Stack heartbeat. Every check is a GET at three-minute intervals and expects HTTP 200. The response body is `{ "ok": true }` when healthy and names the failing component when it returns 503. The workers cache successful health responses for 60 seconds and failures for 5 seconds.

| Slot | Service and URL | What 200 means | What returns 503 | Better Stack check |
|------|-----------------|----------------|-------------------|--------------------|
| 1 | Marketing, `https://gfcweather.com/health` | Marketing HTML contains the GFC marker and every first-party JS bundle returns 200. | The asset binding, HTML marker, or bundle is missing. | HTTP status, GET, expected 200, 3 minutes. |
| 2 | Production app, `https://app.gfcweather.com/api/app-health` | The app shell has the expected marker and mount element, and every referenced JS bundle returns 200. | The shell, marker, mount element, bundle, or asset binding is missing. | HTTP status, GET, expected 200, 3 minutes. |
| 3 | Production API, `https://app.gfcweather.com/api/health` | The app Worker reaches the VPS API and receives its small `{ "ok": true }` response. | The API is unreachable, returns a non-2xx status, or returns an invalid health body. | HTTP status, GET, expected 200, 3 minutes. |
| 4 | Beta app, `https://beta.gfcweather.com/api/app-health` | The beta shell has the expected marker and mount element, and every referenced JS bundle returns 200. | The shell, marker, mount element, bundle, or asset binding is missing. | HTTP status, GET, expected 200, 3 minutes. |
| 5 | Beta API, `https://beta.gfcweather.com/api/health` | The Worker can read the required D1 tables and execute a no-op write statement. | D1 is missing, unreadable, or not writable. | HTTP status, GET, expected 200, 3 minutes. |
| 6 | Mesoscale data, `https://mesoscale.gfcweather.com/health` | HRRR, RAP, and RRFS status records parse, report `complete`, and meet their configured freshness thresholds. | A pointer or health record is missing, invalid, incomplete, unavailable, or stale. The response lists the model. | HTTP status, GET, expected 200, 3 minutes. |
| 7 | Auto-TSTM data, `https://beta.gfcweather.com/api/tstm/health` | Day 1 and Day 2 payloads parse, are not expired, and are within their freshness rules (Day 1: schedule-aware REFS cycle deadlines with 45-minute grace after the usual write; Day 2: 25 hours on `ingestedAt`). Late-ingestion-only issues return **200** with `{ ok: true, stale: true, late: [...] }` so the monitor stays up while the public status page shows degraded. | A day is absent, corrupt, window-expired, unavailable, or late together with a real availability failure. The response lists the day and returns 503. | HTTP status, GET, expected 200, 3 minutes. |
| 8 | Feedback, `https://feedback.gfcweather.com/health` | D1 accepts a read and a no-op delete statement. | D1 is missing, unreadable, or not writable. | HTTP status, GET, expected 200, 3 minutes. |
| 9 | Telemetry, `https://telemetry.gfcweather.com/health` | D1 accepts a read and a no-op delete statement. | D1 is missing, unreadable, or not writable. | HTTP status, GET, expected 200, 3 minutes. |
| 10 | Scheduler and ingest jobs, `https://mesoscale.gfcweather.com/ops/health` | The scheduler, Mesoscale ingest, and Auto-TSTM publish each reported success in the last 90 minutes. | Any heartbeat is absent or older than 90 minutes. The response names the job. | HTTP status, GET, expected 200, 3 minutes. |

The status endpoint itself performs the content checks; the monitor only needs the free HTTP status check. The app and marketing checks read the HTML and every referenced JS bundle through their existing asset binding. Mesoscale and TSTM health use their existing R2 data. The ops endpoint writes heartbeat records to the existing Mesoscale R2 bucket, and each success ping uses the existing Worker. No new binding or paid product is needed.

Set the same random `OPS_HEARTBEAT_SECRET` as a Worker secret on `gfc-mesoscale`, `gfc-mesoscale-scheduler`, and `gfc-beta`. Set `MESOSCALE_HEALTH_URL` on the scheduler to `https://mesoscale.gfcweather.com`, the public Mesoscale Worker origin (its routes are root-path, so `/health` and `/ops/health` there, never under `/api`). Add GitHub Actions secrets `MESOSCALE_INGEST_HEARTBEAT_URL`, `TSTM_INGEST_HEARTBEAT_URL`, `TSTM_STATUS_SYNC_TRIGGER_URL` (set to `https://beta.gfcweather.com/api/internal/tstm-status-sync`), and `OPS_HEARTBEAT_SECRET`. Each URL points to that existing Worker at `/internal/heartbeat/mesoscale-ingest`, `/internal/heartbeat/tstm-ingest`, or the Auto-TSTM status sync trigger; the secret goes in the `Authorization` header and never in the URL. Workflow pings skip when their URL or secret is absent. Scheduler pings skip when its URL or secret is absent. The aggregate check remains red until all three heartbeats have arrived once.

The checks do not probe Clerk, Stripe, or Firebase with test credentials, and they do not prove that feedback or telemetry writes can complete a user request beyond D1's read and no-op delete. They also do not test each production domain alias independently. Better Stack's public pages list SSL/TLD expiry and keyword monitors, but the free-plan feature list does not confirm those are included; the checks above do not depend on them. Keep a manual domain-renewal reminder and use the existing `mesoscale-health.yml` workflow and Cloudflare alerts as secondary signals.

## Versioning

GFC release labels use a flat major version. After the v2 cut, `main` carries v3 as `3.0.0-beta.N`; production remains on `stable/2.x`. A minor such as `v2.1` maps to padded package version `2.1.0`. New stable releases use the flat label as the git tag too (`v2` for `2.0.0`, `v2.1` for `2.1.0`); existing padded tags such as `v2.1.0` stay unchanged and remain supported. Package, runtime, and Sentry versions stay padded SemVer. The patch slot stays `0`. Use short labels (`v2`, `v2.1`) in UI, docs, release titles, changelog prose, PR text, and new flat stable tags.

Beta tags keep their semver prerelease form. The counter belongs to its base version and restarts at `beta.1` for each new major. The first v3 beta is `3.0.0-beta.1`, tagged `v3.0.0-beta.1`. Hotfixes for v2 use the stable line and tags such as `v2.1.0`. Existing stable branches and tags remain historical records. The Terms of Service and Privacy Policy use independent flat integer versions, such as `Version 2`, rather than app semver.

## Workflows

### Production approval plan

Stable changelog audits, release checks, and GitHub release creation finish before the production deploy workflow starts. Its Stage A job runs source validation, lint, typecheck, tests, builds, and deployment planning without a production approval or deploy-capable credentials. Read the `Production deployment plan` in that job's summary. It lists the pinned source and release tag, Workers selected by `watchPaths` with their matching paths, D1 migration files Wrangler will check, Sentry source map uploads, and the VPS action. The plan artifact is reused after approval and checked against the source and manifest before writes.

Every production run with a deployment action waits at one `production-promote` approval immediately before Stage C. The deploy job itself uses that environment, so its protection rules run before any deployment step or deployment secret is available. Stage C performs Worker and D1 writes, Sentry uploads, VPS SSH/rsync, and the requested live or timed rollout. Direct production Worker redeploys use the same plan, summary, and approval sequence. Beta remains ungated. The plan lists source D1 migration files; exact remote pending state is not queried before approval because Stage A has no Cloudflare credentials.

### Production workflow ref and environment protection

Run `deploy-main-to-vps.yml` and standalone production `deploy-workers.yml` from an active `stable/X.x` branch or an approved stable release tag. Their `ref` input selects the source to deploy; it does not select which workflow copy runs. A first job rejects other workflow refs before preflight or deployment. Beta Worker runs stay on `main` and do not use `production-promote`.

The repository owner must configure **Settings -> Environments -> `production-promote` -> Deployment branches and tags -> Selected branches and tags**. Add the branch rule `stable/**` and separate Tag rules for `v2.0.0`, `v2.1.0`, `v2.2.0`, and `v2.3.0`. Use exact release tag names, not `v*`, because beta tags also begin with `v`. Add each new stable tag rule before publishing that release. Keep the required reviewer and turn off **Allow administrators to bypass configured protection rules**. These controls apply to the production deploy jobs because those jobs reference `production-promote`. See [GitHub's environment deployment rules](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#deployment-branches-and-tags).

The same environment currently gates `prepare-stable-promotion.yml` and `bootstrap-stable-release.yml`, which run from `main`. Those jobs now use `stable-branch-admin` so the production ref policy does not block stable-line setup. Before merging this change, the owner must create that environment with a required reviewer, disable administrator bypass, and allow only the `main` branch. Add `STABLE_BRANCH_ADMIN_PAT` as an environment secret there for those two jobs.

The `production-promote` environment currently has no environment secrets, while production credentials are repository secrets. The owner must move production-only credentials into `production-promote` before relying on its branch rule to protect them. This includes `PROD_SSH_HOST`, `PROD_SSH_KEY`, `PROD_SSH_KNOWN_HOSTS`, `CLOUDFLARE_API_TOKEN`, `PRODUCTION_WORKER_SHARED_SECRET`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `ADMIN_UID_ALLOWLIST`, `METRICS_HASH_SALT`, `STRIPE_SECRET_KEY`, `PROD_STRIPE_WEBHOOK_SECRET`, and the `FIREBASE_ADMIN_*` values. Keep the repository-level Cloudflare token beta-scoped, and set a separate production-scoped `CLOUDFLARE_API_TOKEN` environment secret. Do the same for `SENTRY_AUTH_TOKEN` if beta still needs a repository-level token. Environment secrets are only available to jobs after the environment protection rules pass. Never put secret values in workflow files or this document.

### Worker deploys

`deploy-workers.yml` handles beta Workers and standalone production feedback/telemetry redeploys. Beta releases use it automatically; beta can also be redeployed by hand. In `deploy-main-to-vps.yml`, production feedback and telemetry deploy only when their watch paths changed since that Worker’s last successful deploy. `stage` and `none` runs do not change Workers. Manual runs default to the latest beta source or stable branch. Add a Worker by adding one config, D1 migration setting, target, and watch-path entry to `cloudflare/workers.json`. The standalone `gfc-tstm` config stays undeployed.

| Workflow | Purpose | Key inputs |
|----------|---------|-----------|
| `release-beta.yml` | Full beta cut from `main`; scheduled every six hours and manually started with a click. It skips when main has no new commits since the latest beta. | `dry_run`, `only_if_changed`, optional version (`X.Y.Z-beta.N`), `previous_tag` |
| `deploy-workers.yml` | Shared beta and selected production Worker deploy workflow | `target=beta|production`; manual redeploy supports a selected Worker |
| `prepare-stable-promotion.yml` | Promotion PR into `main` | `source_ref=main`, `version=auto` |
| `bootstrap-stable-release.yml` | Create `stable/X.x` at the approved main commit | |
| `release-stable.yml` | Manually create a stable/hotfix release after a clean final audit; publishing triggers production deploy | `line=auto` or `N.x`, `dry_run`, optional `previous_tag`, `baseline_ref`, `auth_backend` (`firebase` default; `clerk-d1` is refused until cutover (#1914) sets the production hostname, then calls `deploy-production-clerk-d1.yml` as `deploy_clerk_d1`, which holds the `production-promote` gate) |
| `redeploy-production.yml` | Ship the current stable head again with no version bump, for small production fixes. Run from the stable branch; needs `production-promote` approval | none (`gh workflow run redeploy-production.yml --ref stable/3.x`) |
| `deploy-main-to-vps.yml` | Preflight tests/builds, then gated production Worker frontend and VPS API deploy; optional VPS frontend for rollback | `ref=auto` selects the highest stable branch; approval remains before mutation |
| `backport.yml` | `backport-2.x` label -> PR against `stable/2.x`; conflicts create a draft PR | PR number and optional line for manual runs |
| `opencode-changelog-audit.yml` | Changelog vs code audit (weekly + release preflight; stateless, baseline = last release tag or `baseline_ref`) | `baseline_ref` bounds range |

The changelog audit reviews the net diff from the verified baseline, split only by size into batches of at most 80 files and 90,000 diff characters, up to 24 batches (about two million characters). Tests, developer docs, CI files and `pnpm-lock.yaml` are not sent. Each batch lists the first-parent commits that touched its files. If the batches together propose more than four entries or more than one section, one more call condenses them. Every batch must complete; incomplete or inconclusive results block release. A single oversized file diff or more than 24 batches still fails closed for manual review. Keep the verified baseline intact rather than moving it past unaudited changes.

Beta release notes list only the pull requests merged since the previous beta tag (`RELEASE_NOTES_MODE: prs`, previous beta found automatically or from `previous_tag`) and link to the full changelog. The stable release owns the corresponding major changelog.

Manual beta runs are a click in Actions, or `gh workflow run release-beta.yml --ref main -f dry_run=false`. Concurrency group `beta-release`. Beta cuts only bump `package.json`; `CHANGELOG.md` is not rewritten.

To stop the automatic cuts, set the `BETA_RELEASE_MODE` repository variable to `manual` (`gh variable set BETA_RELEASE_MODE --body manual`). The automatic cuts come from GitHub's schedule and from the `gfc-mesoscale-scheduler` Worker, which dispatches the workflow with `only_if_changed` ticked, so both are skipped. To cut by hand, untick it: `gh workflow run release-beta.yml --ref main -f dry_run=false -f only_if_changed=false`. Set it back to `auto`, or delete it, to resume the schedule. Any other value also stops them.

### Beta sequence

lint+test -> resolve version, validate next-major lane has real content -> pre-build -> commit only `package.json`, push `main`, tag `vX.Y.Z-beta.N`, **draft** prerelease -> call `deploy-workers.yml` (build with hidden Sentry maps, `node scripts/publish-sentry-sourcemaps.mjs`, `node scripts/verify-sentry-sourcemaps.mjs`, D1 backup and snapshot verification, D1 migrations, Sentry Worker secret, deploy Worker) -> smoke `/`, `/version.json`, `/api/health`, unauthenticated `/api/me/bootstrap` returns 401 -> publish.

### Beta failure recovery

| Situation | Action |
|-----------|--------|
| Worker deploy failed, tag exists | `deploy-workers.yml ref=vX.Y.Z-beta.N` from `main`, or `wrangler rollback --config cloudflare/wrangler.beta.clerk-d1.generated.jsonc` |
| Smoke failed | Fix, redeploy by tag, then publish the draft |
| Draft left open | Redeploy by tag, confirm smoke, publish draft in GitHub or delete it |
| Tag exists, release abandoned | Delete tag + draft before reusing the version |

### Stable and hotfix

Production mutations wait for the single Stage B approval in `production-promote`. `deploy-main-to-vps.yml` consumes the approved plan for feedback/telemetry and app/marketing Workers, then performs its VPS work. `release-stable.yml` remains manually dispatched and does not require a separate approval to publish; stable-line resolution, the final changelog audit, and release checks must pass first. Beta stays ungated. The separate `production` environment (15-minute wait timer, no reviewer) is not used.

The `auth_backend` input is the stable counterpart of the beta input. `firebase` is the default. `scripts/resolve-production-auth-backend.mjs` runs in `resolve_line`, before any version, push or tag step. `clerk-d1` stops the run with an error while `SET_PRODUCTION_CLERK_D1_HOSTNAME` remains in the production Clerk+D1 config. The config now names `app.gfcweather.com`, so `clerk-d1` can release from a `stable/**` ref. `deploy_clerk_d1` runs for `clerk-d1` only: production D1 export with an R2 round-trip check, D1 migrations, then deploy of `wrangler.production.clerk-d1.generated.jsonc`. It runs in `production-promote`, so the owner's approval gates it. Stable and production Firebase behavior is unchanged.

**clerk-d1 ref rule:** `production-promote` allows only `stable/**` branches and approved tags, and it checks the ref of the run that calls `deploy_clerk_d1`, not the pushed release commit. The `clerk-d1` draft is created before that gate, so the resolver also refuses `clerk-d1` from any ref that is not `refs/heads/stable/**`, before any draft exists. Start Release | Stable from the `stable/N.x` branch that matches the line (for example `stable/2.x`), not from `main`. Tags are refused for this path.

**clerk-d1 publish order:** for `clerk-d1`, `release` creates the GitHub release as a draft pinned to the pushed commit. `deploy_clerk_d1` runs next: backup, migrations, Worker deploy, then `scripts/smoke-test-beta-site.mjs` against `https://app.gfcweather.com` with `EXPECTED_VERSION` set to the released version. `publish_clerk_d1` publishes the draft only after all of that succeeds. Local production D1 dumps (`production-d1-backup*.sql`) are git-ignored, so a manual export from a checkout cannot be committed by accident. A failed backup, migration or deploy leaves a draft, not a published release. `publish_clerk_d1` uses `GITHUB_TOKEN`, so the `release: released` event does not start `deploy-main-to-vps.yml`. A clerk-d1 release therefore does not redeploy the VPS or the Firebase-path Worker. If either needs updating, run `deploy-main-to-vps.yml` by hand. The firebase path publishes in `release`, as before.

Stable promotion: click Prepare Main Stable Promotion, review and merge its PR, then click Bootstrap Stable Release Line. Bootstrap creates `stable/N.x` at the approved commit and opens a reviewed PR that starts `main` at `(N+1).0.0-beta.1`. Then run Actions -> Release | Stable -> Run workflow with `auto` (or a line such as `2.x`); the final audit and release checks then run without an approval gate. The version is inferred: a beta package version becomes its stable version, an untagged stable version releases as is, and an already-tagged one advances to the next minor; the stable changelog lane moves into the new version section and resets. Use `dry_run` to see the decision first. Publication triggers Deploy | Production, where the stable source is pinned to a full commit SHA and tests/builds run before the remaining production approval gate. Hotfix: branch from stable -> PR into stable with a hotfix changelog entry -> merge -> Create Stable Release. Backports use the label-driven backport workflow. A production-only fix stays on stable and is not carried to `main`. For a fix that applies to both, merge to `main` first and use `backport-2.x` to open its stable PR. See [workflow rules](workflow.md#backports).

GitHub Release notes: beta = native PR list + changelog link; stable = curated changelog + PR list; hotfix = curated hotfix entry + short PR list.

## Desktop app

The Electron desktop app lives in `desktop/`. It ships as Desktop Beta only, alongside v3 beta releases. No stable 3.x desktop build will be published. The separate stable channel remains on the v2 production line (`stable/2.x`). Tracker: [#2166](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/2166). Windows (NSIS installer) and Linux (AppImage) only for now; macOS waits for a tester and an Apple account.

`release-beta.yml` calls `desktop-release.yml` after it publishes each beta release. The desktop job builds from the `v<version>` tag, attaches the installers to that prerelease and updates the `desktop-channel-beta` feed. It packages the beta web app from that tag with `VITE_BUILD_TARGET=beta`, `BETA_CLERK_PUBLISHABLE_KEY`, and app origin `https://beta.gfcweather.com`. The app uses same-origin `/api` requests, which reach the beta Clerk+D1 Worker. Google sign-in opens `https://beta.gfcweather.com/desktop-sign-in` in the system browser; that page returns a one-time ticket to the desktop app's loopback callback, and the app loads the completion route to redeem it. No stable 3.x desktop build is needed for this flow. If the beta desktop job fails, the web release stays published; re-run the failed job. The beta feed never moves to an older version.

Do not publish a manual beta build: beta versions belong to the beta release. `desktop-release.yml` accepts the v2 production line (`stable/2.x`) for stable builds and `main` for beta builds. The beta build uses Clerk+D1 and `beta.gfcweather.com`; the stable v2 build uses Firebase and `app.gfcweather.com`. No stable/3.x desktop path exists.

Publishing creates the immutable release `desktop-v<version>`, always marked as a prerelease so it never fires the `released` event that starts `deploy-main-to-vps.yml`, and replaces the files in the rolling feed release `desktop-channel-<channel>`. The installed app reads `latest.yml` (Windows) or `latest-linux.yml` from the feed for its channel, downloads in the background and asks to restart. Users switch channel from Help > Update channel. A beta version must be higher than the stable version it follows (`0.2.0-beta.1` after `0.1.0`). Never put desktop tags under `v*`: `release-beta.yml` finds the previous beta with `v*-beta.*`.

Builds are unsigned. Windows shows a SmartScreen warning and updates still install. Signing is a separate funding decision.

## Production Worker and rollback

### Production Clerk+D1 config (not deployed)

`cloudflare/wrangler.production.clerk-d1.jsonc` is the production counterpart of the beta Clerk+D1 config. It names Worker `gfc-production-clerk-d1` and keeps the beta entry point, D1/R2/asset bindings, asset routing and observability. It commits no account id; `CLOUDFLARE_ACCOUNT_ID` supplies one at deploy time. The R2 buckets are named (`gfc-production-firestore-migration-snapshot`, `gfc-production-tstm`). The hostname is `app.gfcweather.com`. One `SET_*` placeholder remains, the D1 id. The D1 id is never committed. `scripts/prepare-production-clerk-d1-config.mjs` injects it from the `PRODUCTION_D1_DATABASE_ID` secret into a git-ignored generated file, and Wrangler refuses to deploy while the placeholder remains. `gfc-production` owns `app.gfcweather.com` until cutover; the first Clerk+D1 production deploy moves the hostname.

For #1910, `cloudflare/production-api-parity.test.mjs` checks the route inventory, CORS, Sentry parsing and selected limits. With root and server dependencies installed, run `node --test cloudflare/production-api-contract.test.mjs` to send the same requests to Express on loopback and the Worker fetch handler. The suite uses in-memory storage and fake identity and billing services. Paths below omit `/api`.

| Route | Express | Worker | Shared cases or absence checks |
|---|---|---|---|
| GET health | Yes | Yes | Both return 200 and ok. Only the Worker probes D1. |
| POST sentry-tunnel | Yes | Yes | Invalid envelope returns 400. No upstream delivery. |
| GET capabilities/status, tstm/latest, tstm/status | Yes | Yes | Disabled capability and both 404s. Enabled ingestion and cache contents are outside this test. |
| GET billing/config | Yes | Yes | Compare the complete configured response. Missing return origin disables checkout on both. |
| POST billing/checkout, billing/portal | Yes | Yes | Anonymous requests, invalid plan, missing customer and successful session URLs. |
| POST billing/webhook | Yes | Yes | Missing signature rejected and signed unknown event acknowledged. No subscription changes tested here. |
| POST cloud-cycles | Yes | Yes | Anonymous and free users, malformed JSON payload, over 750,000 bytes, successful save, severe saves 100 and 101. |
| GET cloud-cycles and GET/PATCH/DELETE cloud-cycles/:id | No, direct Firestore | Yes | Express 404. Worker list, rename, load, delete and missing item. |
| POST metrics/event | Yes | Yes | Authentication, unknown event, oversized body and a recorded cycle save. |
| GET admin/metrics | Yes | Yes | Anonymous, forbidden and allowlisted seven-day response shape. No count comparison. |
| GET/PUT user/settings, GET user/entitlement and user/metrics | No | Yes | Express 404. Worker settings round trip, premium status and metrics response key. |
| GET/PUT workflow-awareness and DELETE workflow-awareness/:id | No | Yes | Express 404. Worker save, list, delete and empty list. |
| GET/POST custom-products and PATCH/DELETE custom-products/:id | No | Yes | Express 404. Worker create, list, revise and delete by version. |
| POST account/delete | Yes | No | Express rejects wrong confirmation and stale auth. Worker returns 404. Clerk user.deleted cleanup has separate Worker coverage under #2286. |
| Bootstrap, invite claim, Clerk webhook, desktop ticket, TSTM health and status sync, forecast/discussion/verification records | No | Worker only | Inventory only in this comparison. |

**Owner decisions.** Should forecast, discussion and verification records stay browser-local? Should the Worker support annual promotions and require both prices like Express, or allow checkout with one price? Should the Worker require an installation ID for every metric and reject unsupported admin windows, or follow Express's optional ID and default window? Decide whether the VPS daily device cap and dedupe rules define the expected dashboard counts. The in-memory admin fixtures cannot establish count parity.

The paired suite does not exercise Firestore security rules, D1 triggers, deployed rate limiters or a signed-in beta walkthrough. The separate Worker suite covers settings and workflow validation, custom product gates and the 20-slot cap.

`release-stable.yml` publishes a stable release before `deploy-main-to-vps.yml` starts. The deploy workflow runs checks, builds artifacts, and publishes its plan before the approval gate. After approval it deploys the planned feedback/telemetry Workers, publishes Sentry maps, deploys the VPS API, deploys `gfc-production` to `app.gfcweather.com`, builds and deploys `gfc-marketing` to the apex and `www`, then smoke-tests both Workers. It skips marketing when the approved plan has no marketing artifact. `action=stage` prepares the VPS staging preview and timed VPS rollout. The VPS cron cannot activate a Worker, so Workers change only when the production workflow runs with `action=live`.

The app Worker serves `/assets/*` with immutable caching, serves SPA routes from its asset binding, and proxies `/api/*` and `/api/sentry-tunnel` through `https://gfc.weatherboysuper.com` to the existing VPS API. Both the production and beta Worker configs run `/assets` and `/assets/*` through the Worker first: a successful HTML SPA fallback for a missing asset becomes a `no-store` 404 that keeps the `_headers` security headers, while non-2xx asset responses pass through unchanged. The marketing Worker serves static pages, redirects plain HTTP requests to HTTPS, redirects legacy app paths to `app.gfcweather.com`, and forwards `/api/*` through its service binding to `gfc-production`. It sends other `www` requests to the apex. Both workers apply security headers. Install [`server/nginx-legacy-redirect.conf`](../../server/nginx-legacy-redirect.conf) after cutover so the VPS sends page requests to the app hostname and leaves API paths on the VPS.

To roll back the app, run `wrangler rollback --config cloudflare/wrangler.production.jsonc`; roll back the marketing Worker with `wrangler rollback --config cloudflare/wrangler.marketing.jsonc`. If the API also needs rollback, run `deploy-main-to-vps.yml` with the previous stable release tag and `deploy_action=live`. For a tag predating Worker support, set `deploy_worker=false`; the workflow uses an inline version-marker fallback and skips Worker deploys. Older refs without marketing files skip the marketing build and deploy. Set `deploy_vps_frontend=true` only when the VPS frontend is needed. Serving it requires an owner-side traffic-route change to send the app hostname to the VPS and disabling the legacy nginx redirect.

Production frontend deploys require `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `PRODUCTION_WORKER_SHARED_SECRET` in GitHub Actions. The workflow installs the same secret on both production Workers and in the VPS API environment so the marketing-to-app service binding can forward a verified client IP. Never print or commit secret values.

## VPS layout

```
/var/www/gfc/{releases/<v>,current->}            optional production frontend rollback copy
/var/www/gfc-staging/{releases/<v>,current->}    staging (beta-mode build)
/opt/gfc-analytics/{releases,current->,config/{production-release.json,.env},logs}
/opt/gfc-staging-analytics/   port 3008, own .env (never prod credentials)
/opt/gfc-beta-analytics/      retired beta API (no beta workflow deploys it any more)
```

Setup: `scripts/setup-vps.sh`; nginx `server/nginx.conf`, `server/nginx-staging.conf`. Optional timed rollout: `/etc/cron.d/gfc-rollout` runs `node release/check-rollout.mjs`; manual promote `bash /opt/gfc-analytics/current/release/promote-release.sh [--force]`. Emergency full deploy: set `"action": "live"` in `deploy/production-release.json`. Server capability switches live in `deploy/{beta,staging,production,common}-deployment-config.json` and are read from the ref being deployed. Validate with `node scripts/validate-production-release.mjs`.

Troubleshooting: [hosted-rollout](../operations/hosted-rollout.md).

## Secrets (names only)

`GH_PAT`, `OPENCODE_API_KEY`, `VITE_FIREBASE_*`, `VITE_SENTRY_DSN`, `SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` (web project), `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CF_ACCOUNT_ID`, `CF_ANALYTICS_API_TOKEN`, `TELEMETRY_HASH_SECRET`, `PROD_SSH_*`, `ADMIN_UID_ALLOWLIST`, `METRICS_HASH_SALT`, `STRIPE_*`, `FIREBASE_ADMIN_*`, `BETA_CLERK_PUBLISHABLE_KEY`, `BETA_D1_DATABASE_ID`, `PRODUCTION_CLERK_PUBLISHABLE_KEY`, `PRODUCTION_D1_DATABASE_ID` (clerk-d1 only, `production-promote` environment), `PRODUCTION_WORKER_SHARED_SECRET` (same GitHub Actions and Worker value, copied into the VPS API environment), `TODOIST_API_TOKEN`. Never print or commit values. Deploy workflows copy `VITE_SENTRY_DSN` to `SENTRY_BROWSER_DSN` on the VPS for `/api/sentry-tunnel`. The beta Worker serves the tunnel itself, so the shared beta deploy sets the same value as a secret on the `gfc-beta` Worker.

## Other ops references

| Topic | Doc |
|-------|-----|
| Banner (`public/alert-banner.json`) | [alert-banner](../operations/alert-banner.md) |
| Firestore TTL (`processedStripeWebhookEvents` 30d, `adminMetricDedupes` 35d; set per Firebase project) | [firestore-retention](../operations/firestore-retention.md) |
| Firestore rules deploy/verify | [firestore-rules-deployment](../operations/firestore-rules-deployment.md), [firestore-rules-verification](../firestore-rules-verification.md) |
| Emergency disable | [emergency-feature-disable](../operations/emergency-feature-disable.md) |
| OpenCode bots (schedules, limits, turning off) | [opencode-maintenance](../operations/opencode-maintenance.md) |
| Todoist sync | [github-todoist-sync](../github-todoist-sync.md) |
| Telemetry | [telemetry operations](../operations/telemetry.md) |
| Support/privacy requests | [v1.7-support-and-privacy](../operations/v1.7-support-and-privacy.md) |
| Full release procedure | [release-workflow](../operations/release-workflow.md), [releasing-beta](../releasing-beta.md) |
