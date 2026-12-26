# v3 account and secret inventory

Issue #1926. This file records names only, never values. It was built from the code and workflows in this repository. Remote dashboard state (whether a name is set, who owns it, what it can do) is **UNVERIFIED** everywhere. The [agent reference](../agents/reference.md) has the matching names-only environment contract.

## Accounts, owners and recovery

The release owner confirmed on Dec 25 that all listed accounts are theirs alone. The steps below are based on vendor documentation. Account access, current configuration, and successful recovery have not been inspected, so those facts remain **UNVERIFIED**.

| System | Resources named in the repo | Owner | Rotation | Recovery and restore access |
| --- | --- | --- | --- | --- |
| Cloudflare Workers | `gfc-beta`, `gfc-production`, `gfc-production-clerk-d1`, `gfc-marketing`, `gfc-telemetry`, `gfc-feedback`, `gfc-mesoscale`, `gfc-mesoscale-scheduler`, `gfc-tstm` | Release owner (sole) | Rotate the Cloudflare API token in dashboard/API token settings, update GitHub Actions secrets, run a non-production deployment, then revoke the old token. Exact token scopes, overlap behavior, and current consumers are **UNVERIFIED**. See [API token docs](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/). | Recover account access through Cloudflare's documented account recovery and MFA process. Recovery email, MFA factors, and backup access are **UNVERIFIED**. Recreate scoped tokens and restore Worker secrets from the owner's approved secret store. Secret-store access and completeness are **UNVERIFIED**. |
| Cloudflare DNS | `gfcweather.com`, `www`, `app`, `beta`, `feedback`, `telemetry` subdomains; `gfc.weatherboysuper.com` and `staging-gfc.weatherboysuper.com` (VPS; DNS provider UNVERIFIED) | Release owner (sole) | DNS records are not secrets. Rotate Cloudflare account/API credentials as above. VPS domain provider and its credential process are **UNVERIFIED**. | Restore records from reviewed zone export or documented records, then verify DNS resolution and routes. Whether a current zone export exists and the VPS DNS provider are **UNVERIFIED**. See [Cloudflare DNS record docs](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/). |
| Cloudflare D1 and R2 backups | D1 `gfc-beta`, `gfc-production`, `gfc-feedback`, `gfc-telemetry`; R2 `gfc-beta-firestore-migration-snapshot`, `gfc-production-firestore-migration-snapshot`, `gfc-tstm`, `gfc-production-tstm`, and the mesoscale bucket named by the `R2_BUCKET` secret | Release owner (sole) | Rotate R2 access keys in R2 API token settings, update the affected Actions secrets, test the ingest path with non-production data, then revoke old keys. Current key scope and all consumers are **UNVERIFIED**. See [R2 authentication docs](https://developers.cloudflare.com/r2/api/s3/tokens/). | D1 restore requires an export and import into an empty database; see [cutover runbook](cutover-runbook.md). R2 recovery requires the bucket/object version or an independent backup and credentials with required permissions. Versioning, retention, backup coverage, and restore access are **UNVERIFIED**. |
| Clerk | Beta and production instances, API keys, JWT key, webhook signing secret | Release owner (sole) | Add a new Secret Key, update consumers, verify Backend API use, then revoke old key. For webhook signing secret, create a parallel endpoint, update and verify the new secret, then remove the old endpoint. JWT signing key rotation procedure depends on verifier configuration and is **UNVERIFIED**. See [Clerk rotation docs](https://clerk.com/docs/guides/secure/rotate-api-keys) and [signing keys](https://clerk.com/docs/guides/sessions/signing-keys). | Use Clerk dashboard account recovery. Recovery factors and instance access are **UNVERIFIED**. Lost keys must be replaced, not retrieved; exact webhook endpoint and JWT verifier recovery are **UNVERIFIED**. |
| Stripe | API key, price ids, webhook endpoints and signing secrets | Release owner (sole) | Create/rotate a restricted or standard API key in Workbench, update consumers, verify requests, then expire the old key. Rotate each webhook endpoint secret and update the corresponding Worker/VPS consumer. Exact dashboard mode and endpoint inventory are **UNVERIFIED**. See [Stripe key rotation](https://docs.stripe.com/keys#reduce-risk) and [webhook secret rotation](https://docs.stripe.com/webhooks#roll-endpoint-signing-secrets). | Recover dashboard access through Stripe account recovery. Recovery factors and access are **UNVERIFIED**. Recreate lost keys and webhook secrets; price IDs are identifiers and should be re-read from the account, not rotated. |
| Firebase | Admin service account used for export, web app config, Firestore | Release owner (sole) | Prefer workload identity where available. If a service-account key is required, create a replacement key, update export/deploy consumers, verify, then disable and delete the old key. Key consumers and IAM scope are **UNVERIFIED**. See [service-account key guidance](https://cloud.google.com/iam/docs/keys-create-delete). | Recover Google Cloud project access using Google's account recovery. Project recovery contacts and backup administrators are **UNVERIFIED**. Restore Firestore only from a confirmed export/backup; coverage and tested restore procedure are **UNVERIFIED**. |
| VPS | SSH access, `/opt/gfc-analytics/config/.env`, `/opt/gfc-staging-analytics/config/.env` | Release owner (sole) | Add a replacement SSH key, update authorized access and deploy secrets, verify a non-production login/deploy, then remove the old key. Host-specific steps, alternate access, and secret-store procedure are **UNVERIFIED**. | Restore access through the hosting provider console and rebuild env files from the approved secret store. Provider, console access, and secret-store completeness are **UNVERIFIED**. |
| GitHub, Sentry, Better Stack, Discord | Actions secrets, Sentry project, status page and monitors, webhooks | Release owner (sole) | Rotate each credential in its issuing service, update GitHub Actions or Worker consumers, verify the integration, then revoke the old credential. Exact credential locations and overlap behavior are **UNVERIFIED**. Use each vendor's current credential-management procedure. | Recover each account through its vendor recovery flow. Recovery factors, backup admins, project ownership, and restoration of deleted dashboards/webhooks are **UNVERIFIED**. |

## Clerk and Stripe Worker

The beta and production Clerk+D1 Workers share this code:

- `cloudflare/beta-worker-auth.mjs`: `CLERK_SECRET_KEY`, `CLERK_JWT_KEY`, `CLERK_AUTHORIZED_PARTIES`, `PUBLIC_ORIGIN`.
- `cloudflare/beta-desktop-sign-in.mjs`: `CLERK_SECRET_KEY`.
- `cloudflare/beta-clerk-d1-worker.mjs`: `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_ANNUAL_STANDARD`.

The Wrangler configs declare `PUBLIC_ORIGIN` under `vars`, but not the other values listed above.

### Which Worker secrets the workflows upload

- `.github/workflows/deploy-production-clerk-d1.yml` uploads only `SENTRY_BROWSER_DSN` (from `VITE_SENTRY_DSN`), `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (from `PROD_STRIPE_WEBHOOK_SECRET`), `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_ANNUAL_STANDARD` and `ADMIN_UID_ALLOWLIST`.
- **It does not upload `CLERK_SECRET_KEY`, `CLERK_JWT_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET` or `ADMIN_CLERK_ID_ALLOWLIST`.** The owner has to set any of these that production needs with `wrangler secret put`.
- `.github/workflows/deploy-workers.yml` (beta) uploads `SENTRY_BROWSER_DSN` and `OPS_HEARTBEAT_SECRET`, and puts `MESOSCALE_DISPATCH_TOKEN` on the scheduler Worker as `GITHUB_DISPATCH_TOKEN`.
- `.github/workflows/deploy-main-to-vps.yml` puts `PRODUCTION_WORKER_SHARED_SECRET` on the `gfc-production` and `gfc-marketing` Workers.
- `BETTERSTACK_*` Worker secrets are set by hand; see [auto-tstm-operations.md](auto-tstm-operations.md).

## Other Worker environment names

Bindings are listed with secrets and vars because all are part of the Worker environment.

- `cloudflare/beta-clerk-d1-worker.mjs` (and its `beta-*.mjs` helpers): `DB`, `ASSETS`, `FIRESTORE_SNAPSHOT`, `TSTM_BUCKET`, `PUBLIC_ORIGIN`, `CORS_ALLOWED_ORIGINS`, `ADMIN_UID_ALLOWLIST`, `ADMIN_CLERK_ID_ALLOWLIST`, `ANNUAL_DISPLAY_PRICE`, `MONTHLY_DISPLAY_PRICE`, `BETA_INVITE_PATH`, `BETA_INVITE_TOKEN`, `EMERGENCY_DISABLED_CAPABILITIES`, `TSTM_GENERATION_ENABLED`, `CUSTOM_PRODUCTS_HOSTED_ENABLED`, `OPS_HEARTBEAT_SECRET`, `SENTRY_DSN`, `SENTRY_BROWSER_DSN`.
- Rate-limit bindings in both Clerk+D1 configs: `SENTRY_TUNNEL_RATE_LIMIT`, `CLOUD_CYCLE_SAVE_RATE_LIMIT`, `BILLING_CHECKOUT_RATE_LIMIT`, `BILLING_PORTAL_RATE_LIMIT`, `ADMIN_METRICS_RATE_LIMIT`, `METRICS_EVENT_RATE_LIMIT`, `CAPABILITIES_STATUS_RATE_LIMIT`, `TSTM_READ_RATE_LIMIT`, `BILLING_WEBHOOK_RATE_LIMIT`, `DESKTOP_SIGN_IN_TICKET_RATE_LIMIT`.
- `cloudflare/marketing-worker-api.mjs`: `PRODUCTION_WORKER_SHARED_SECRET`, `APP_WORKER`.
- `cloudflare/site-worker-api.mjs`: `API_ORIGIN`, `PRODUCTION_WORKER_SHARED_SECRET`.
- `cloudflare/marketing-worker.mjs`, `cloudflare/site-worker-hosts.mjs`: `CANONICAL_HOST`, `WWW_HOST`, `APP_ORIGIN`, `API_ORIGIN`.
- `cloudflare/telemetry-worker.mjs` and `cloudflare/telemetry/`: `TELEMETRY_DB`, `TELEMETRY_EVENTS`, `TELEMETRY_RATE_LIMITER`, `TELEMETRY_DISCORD_WEBHOOK_URL`, `TELEMETRY_DASHBOARD_URL`, `TELEMETRY_HASH_SECRET`, `TELEMETRY_ALLOWED_ORIGINS`, `FIREBASE_PROJECT_ID`, `CF_ACCOUNT_ID`, `CF_ANALYTICS_API_TOKEN`, `DISCORD_PING_USER_ID`, `CF_ACCESS_ALLOWED_EMAILS`, `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`.
- `cloudflare/feedback/`: `FEEDBACK_ALLOWED_ORIGINS`, `FEEDBACK_DB`, `FEEDBACK_HASH_SALT`, `FIREBASE_PROJECT_ID`, `FEEDBACK_ADMIN_ORIGIN`, `FEEDBACK_ADMIN_TOKEN`, `FEEDBACK_DISCORD_TAG_BETA`, `FEEDBACK_DISCORD_TAG_PROD`, `FEEDBACK_DISCORD_WEBHOOK_URL`, `FEEDBACK_DISCORD_UPDATES_WEBHOOK_URL`, and, in `access.mjs`, `CF_ACCESS_ALLOWED_EMAILS`, `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`.
- `cloudflare/tstm-worker.mjs`, `cloudflare/tstm-status-sync.mjs`: `TSTM_BUCKET`, `CORS_ALLOWED_ORIGINS`, `BETTERSTACK_API_TOKEN`, `BETTERSTACK_STATUS_PAGE_ID`, `BETTERSTACK_TSTM_RESOURCE_ID`, `BETTERSTACK_TSTM_MONITOR_ID`, `BETTERSTACK_REQUESTER_EMAIL`.
- `cloudflare/mesoscale-*.mjs`: `MESOSCALE_BUCKET`, `STALE_AFTER_MINUTES`, `STALE_AFTER_MINUTES_BY_MODEL`, `PUBLIC_BASE_URL`, `CORS_ALLOWED_ORIGINS`, `OPS_HEARTBEAT_SECRET`, `BETTERSTACK_API_TOKEN`, `BETTERSTACK_STATUS_PAGE_ID`, `BETTERSTACK_REQUESTER_EMAIL`, `MESOSCALE`, `GITHUB_DISPATCH_TOKEN`, `GITHUB_REPOSITORY`, `WORKFLOW_REF`, `MESOSCALE_HEALTH_URL`.
- `cloudflare/write-freeze.mjs`: `GFC_WRITE_FREEZE`.
- `cloudflare/discord-ping.mjs`: `DISCORD_PING_USER_ID`.
- Test injection points, not configuration: `FETCH`, `JWKS_FETCH`, `NOW`.

Bindings and vars are declared in the `cloudflare/wrangler*.jsonc` files.

## VPS server environment

`.github/workflows/deploy-main-to-vps.yml` writes `/opt/gfc-analytics/config/.env` (production) and `/opt/gfc-staging-analytics/config/.env` (staging). The deploy copies it into the server release directory, where `server/load-env.js` loads it. `CONFIG_PATH` selects the release manifest, not the `.env` file.

- Written or expected by the deploy: `PORT`, `LOG_DIR`, `APP_BASE_URL`, `SERVER_TARGET`, `ADMIN_UID_ALLOWLIST`, `METRICS_HASH_SALT`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_ANNUAL_STANDARD`, `STRIPE_PRICE_ANNUAL_PROMO`, `STRIPE_PROMO_START`, `STRIPE_PROMO_END`, `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`, `SENTRY_DSN`, `SENTRY_BROWSER_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE`, `PRODUCTION_WORKER_SHARED_SECRET` (production).
- Also read by server code: `BETA_WORKER_SHARED_SECRET`, `SENTRY_TRACES_SAMPLE_RATE`, `EMERGENCY_DISABLED_CAPABILITIES`, `GFC_WRITE_FREEZE`, `TSTM_GENERATION_ENABLED`, `TSTM_INGESTION_ENABLED`, `TSTM_INGESTION_INTERVAL_MS`, `TSTM_GENERATION_TIMEOUT_MS`, `TSTM_CACHE_DIR`, `HERBIE_DIR`, `PYTHON`, `PYTHON_BIN`, `CONFIG_PATH`.

The deploy rewrites the file, so a `GFC_WRITE_FREEZE` added by hand does not survive a VPS deploy.

## Client build names

These are compiled into the browser or desktop bundle, so their values are public once built: `VITE_BUILD_TARGET`, `VITE_PRODUCTION_AUTH_BACKEND`, `VITE_BETA_AUTH_BACKEND`, `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT`, `VITE_SENTRY_SOURCEMAPS`, `VITE_FEEDBACK_API_URL`, `VITE_TELEMETRY_BASE_URL`, `VITE_MESOSCALE_WORKER_URL`, `VITE_MESOSCALE_WORKER_URL_LOCAL`, `VITE_MESOSCALE_WORKER_URL_BETA`, `VITE_MESOSCALE_WORKER_URL_STAGING`, `VITE_MESOSCALE_WORKER_URL_PRODUCTION`, `VITE_MESOSCALE_DEMO`, `VITE_MESOSCALE_FIXTURES`.

## GitHub Actions names

Workflow file names are under `.github/workflows/`. Whether each name exists, and at which repository or environment scope, is **UNVERIFIED**.

| Secret names | Workflows |
| --- | --- |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | `deploy-main-to-vps`, `deploy-production-clerk-d1`, `deploy-workers`, `release-beta`, `release-stable` |
| `BETA_D1_DATABASE_ID` | `deploy-workers`, `release-beta` |
| `PRODUCTION_D1_DATABASE_ID`, `PRODUCTION_CLERK_PUBLISHABLE_KEY` | `deploy-production-clerk-d1`, `release-stable` |
| `BETA_CLERK_PUBLISHABLE_KEY` | `deploy-workers`, `release-beta`, `desktop-release` |
| `STRIPE_SECRET_KEY`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_ANNUAL_STANDARD`, `PROD_STRIPE_WEBHOOK_SECRET`, `ADMIN_UID_ALLOWLIST` | `deploy-main-to-vps`, `deploy-production-clerk-d1`, `release-stable` |
| `BETA_STRIPE_WEBHOOK_SECRET` (VPS staging), `METRICS_HASH_SALT`, `PRODUCTION_WORKER_SHARED_SECRET`, `PROD_SSH_HOST`, `PROD_SSH_KEY`, `PROD_SSH_KNOWN_HOSTS`, `SENTRY_DSN`, `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` | `deploy-main-to-vps` |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_AUTH_DOMAIN` | `deploy-main-to-vps`, `desktop-release` |
| `VITE_FIREBASE_PROJECT_ID` | `deploy-main-to-vps`, `desktop-release`, `deploy-workers`, `release-beta` |
| `VITE_SENTRY_DSN` | `deploy-main-to-vps`, `deploy-production-clerk-d1`, `deploy-workers`, `release-beta`, `release-stable` |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | `deploy-main-to-vps`, `deploy-production-clerk-d1`, `deploy-workers`, `release-beta`, `release-stable` |
| `OPS_HEARTBEAT_SECRET` | `deploy-workers`, `release-beta`, `mesoscale-ingest`, `tstm-ingest` |
| `MESOSCALE_DISPATCH_TOKEN` | `deploy-workers`, `release-beta` |
| `R2_BUCKET` | `deploy-workers`, `release-beta`, `mesoscale-ingest` |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | `mesoscale-ingest`, `tstm-ingest` |
| `MESOSCALE_INGEST_HEARTBEAT_URL` | `mesoscale-ingest` |
| `TSTM_R2_BUCKET`, `TSTM_INGEST_HEARTBEAT_URL`, `TSTM_STATUS_SYNC_TRIGGER_URL` | `tstm-ingest` |
| `TODOIST_API_TOKEN` | `github-todoist-sync` |
| `STABLE_BRANCH_ADMIN_PAT` | `bootstrap-stable-release`, `prepare-stable-promotion` |
| `GH_PAT` | `backport`, `opencode-changelog-audit`, `opencode-changelog-pr`, `opencode`, `release-beta`, `release-stable` |
| `OPENCODE_API_KEY` | `ocr-review`, `opencode-changelog-audit`, `opencode-changelog-pr`, `opencode-issue-triage`, `opencode`, `release-stable` |
| `GITHUB_TOKEN` (provided by GitHub) | `opencode` |

| Variable names | Workflows |
| --- | --- |
| `MESOSCALE_WORKER_URL` | `deploy-main-to-vps`, `deploy-production-clerk-d1`, `deploy-workers`, `desktop-release`, `mesoscale-health`, `release-beta` |
| `PRODUCTION_SIGNIN_BANNER` | `deploy-production-clerk-d1` |
| `MESOSCALE_INGEST_ENABLED` | `mesoscale-ingest` |
| `TSTM_INGEST_ENABLED` | `tstm-ingest` |
| `OCR_LLM_MODEL`, `OCR_LLM_PROTOCOL`, `OCR_LLM_URL` | `ocr-review` |

## Scripts and Firestore export

Credential and resource names read by scripts (CI bookkeeping names such as `GITHUB_*` are omitted):

- `scripts/render-mesoscale-wrangler.mjs`: `CLOUDFLARE_ACCOUNT_ID`, `MESOSCALE_R2_BUCKET`, `MESOSCALE_PUBLIC_BASE_URL`.
- `scripts/prepare-production-clerk-d1-config.mjs`: `PRODUCTION_D1_DATABASE_ID`. `scripts/prepare-beta-clerk-d1-config.mjs`: `BETA_D1_DATABASE_ID`.
- `scripts/publish-sentry-sourcemaps.mjs`, `scripts/verify-sentry-sourcemaps.mjs`: `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`.
- `scripts/run-opencode-maintenance.mjs`, `scripts/run-opencode-changelog-audit.mjs`: `OPENCODE_API_KEY`.
- `scripts/tstm/publish.py`: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `TSTM_R2_BUCKET`.
- `scripts/mesoscale/ingestion/cli.py`: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
- `scripts/verify-beta-snapshot-manifest.mjs`: `EXPECTED_BETA_FIREBASE_PROJECT_ID`.

`server/export-firestore-beta-snapshot.mjs` requires `FIREBASE_ADMIN_PROJECT_ID`, `BETA_FIREBASE_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL` and `FIREBASE_ADMIN_PRIVATE_KEY`. It builds a Firebase Admin service account credential from the three `FIREBASE_ADMIN_*` names and checks the project id against `BETA_FIREBASE_PROJECT_ID`.
