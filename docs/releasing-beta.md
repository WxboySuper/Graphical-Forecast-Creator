# Beta release (Cloudflare Workers)

Beta is a **release channel** on `main`, not a branch. It is an **open beta**: `beta.gfcweather.com` is open to any user and has no invite step. Complimentary premium for chosen testers is still granted by hand on the user's entitlement document. User feedback is collected by the separate feedback Worker; see [operations/beta-feedback.md](operations/beta-feedback.md).

Every beta deploy uses the Clerk+D1 backend. There is no Firebase-backed or VPS-backed beta any more. The **Release | Beta** workflow (`release-beta.yml`) cuts a beta version from `main`, publishes a GitHub prerelease, and deploys `beta.gfcweather.com` through the shared **Deploy beta to Cloudflare Workers** workflow (`deploy-workers.yml`), which is also the emergency redeploy path for an existing ref. One deploy path means a redeploy ends with the same Worker config a normal release produces: D1 backup and migrations, Clerk build settings, and the Sentry tunnel secret. See [operations mesoscale worker](operations/mesoscale-worker.md) for the separate catalog Worker deploy.

The beta API (`/api/*`) is served by the `gfc-beta` Worker itself against its D1 database. The old VPS beta API (`/opt/gfc-beta-analytics`) is no longer deployed by any beta workflow. Production (`app.gfcweather.com`) is unchanged and still uses Firebase plus the VPS API.

Deploys use `wrangler deploy` from GitHub Actions only. Cloudflare **Workers Builds** (Git-connected automatic deploys) are intentionally not enabled; observability for the `gfc-beta` Worker is configured in `cloudflare/wrangler.beta.clerk-d1.jsonc` instead.

## Prerequisites

- Run the workflow from the `main` branch ref.
- Changes on `main` include user-facing notes under `### Next major / beta` in `CHANGELOG.md` (the file is not rewritten on beta cuts; only `package.json` is bumped).
- Repository secrets listed below are configured.
- `GH_PAT` can push the release commit and release tag to `main`.

## Run from the Actions UI (humans)

1. Open **Actions → Release | Beta → Run workflow** (branch: `main`).
2. Optionally set **version** to an explicit `X.Y.Z-beta.N` (must be newer than the latest tag and not already tagged).
3. Optionally set **previous_tag** for generated merged-PR release notes.
4. Leave **only_if_changed** on to skip the release when `main` has no commits since the latest beta tag (ignored when an explicit version or dry run is requested).
5. Use **dry_run** to lint/test, resolve the version, validate the changelog lane, run a pre-build without Sentry upload, and preview release notes.

## Run from the GitHub API (agents and automation)

```bash
gh workflow run release-beta.yml \
  --ref main \
  -f dry_run=false \
  -f only_if_changed=true
```

## What the workflow does

1. On `main`, runs `pnpm lint`, the full test suite, and the beta Worker tests.
2. Resolves the next beta version and validates the next-major changelog lane (comments and empty headings do not count as content).
3. **Pre-build** on `main` with the target version applied locally (no Sentry upload) before any tag is created. The pre-build requires `BETA_CLERK_PUBLISHABLE_KEY`.
4. Unless `dry_run`, commits **only** `package.json` when it changes (retry of an untagged version reuses the current `main` commit), pushes to `main`, creates and pushes the annotated **`vX.Y.Z-beta.N` git tag** with `GH_PAT`, then creates a **draft** GitHub prerelease. Release notes use the **next-major lane** from `CHANGELOG.md`.
5. Calls `deploy-workers.yml` with the new tag: build with Sentry source maps, back up D1 to R2 and verify the round-trip, verify the Firestore migration snapshot, apply D1 migrations, set the `SENTRY_BROWSER_DSN` Worker secret, and deploy the Clerk+D1 Worker.
6. Smoke-tests `/`, `/version.json`, `/api/health`, and that `/api/me/bootstrap` rejects an unauthenticated request with 401.
7. Publishes the draft GitHub prerelease after smoke tests pass.

Concurrency group: `beta-release`.

## Emergency redeploy

Run **Deploy beta to Cloudflare Workers** from `main` with `ref=main` or `ref=vX.Y.Z-beta.N` to redeploy an existing commit or tag without cutting a new version. It runs the same deploy steps as a release, including the D1 backup, snapshot verification, migrations, and Sentry secret. Refs from before the Clerk+D1 backend cannot be deployed; the workflow refuses them and says so.

## Recover from a failed run

| Situation | What to do |
| --- | --- |
| Worker deploy failed after the tag exists | Run **Deploy beta to Cloudflare Workers** from `main` with `ref=vX.Y.Z-beta.N`, or `wrangler rollback --config cloudflare/wrangler.beta.clerk-d1.generated.jsonc` (the workflow logs the exact command). |
| Smoke tests failed | Fix the site, redeploy with `deploy-workers.yml` and `ref=vX.Y.Z-beta.N`. Worker rollback command is logged in the workflow. |
| Draft GitHub release left open | Redeploy with `deploy-workers.yml` and `ref=vX.Y.Z-beta.N`, confirm smoke tests pass, then publish the draft in GitHub **Releases**, or delete the draft if abandoning that version. Do **not** rerun **Release \| Beta** to publish. |
| Tag exists but release abandoned | Delete the erroneous tag and draft release in GitHub before retrying the same version. |

The git tag is created **before** deploy (when the draft release is created), so `ref=v<version>` recovery works even while the GitHub release is still a draft.

## Secrets and variables

| Name | Used for |
| --- | --- |
| `GH_PAT` | Push release commit and tag |
| `BETA_CLERK_PUBLISHABLE_KEY` | Beta frontend build (Clerk sign-in) |
| `BETA_D1_DATABASE_ID` | Beta D1 database id for the generated Worker config |
| `VITE_FIREBASE_PROJECT_ID` | Verifies the Firestore migration snapshot's project id during deploy |
| `VITE_SENTRY_DSN` | Beta frontend build; also set as the `SENTRY_BROWSER_DSN` secret on the `gfc-beta` Worker so its `/api/sentry-tunnel` accepts envelopes and its server-side error reporter can post Worker failures (it reads `SENTRY_DSN` first, then `SENTRY_BROWSER_DSN`) |
| `VITE_TELEMETRY_BASE_URL` | Optional telemetry Worker URL override |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | Deploy build source maps (not dry-run pre-build) |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Wrangler deploy and D1/R2 access |

`MESOSCALE_WORKER_URL` (repository variable) enables the mesoscale catalog Worker deploy and build setting. `github.token` creates and publishes the GitHub Release.
