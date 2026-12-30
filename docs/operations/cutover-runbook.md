# v3 production cutover runbook

This is the ordered runbook for the v3 switch-over (issues #1909 and #1924, covering #1911, #1913 and #1914). The cutover is one-way.

> **The switch-over needs the release owner's explicit OK.** Nothing in this document authorizes a production action. Do not freeze, deploy, move a domain, change Stripe, Clerk, DNS or Firebase, export real data, or send a user notice without it.

See also the [write freeze runbook](cutover-write-freeze.md), [release workflow](release-workflow.md), [cutover decisions](v3-cutover-decisions.md) and the account and secret inventory (`docs/operations/v3-account-secret-inventory.md`, added separately under #1926). There is no separate staging rehearsal (decided 2026-12-22): beta is the rehearsal, and the cutover needs a working rollback. A local rehearsal with synthetic data is in [`cloudflare/migration-rehearsal/`](../../cloudflare/migration-rehearsal/README.md).

Items marked **UNVERIFIED** or **OWNER TO DECIDE** are open. Each one is a **no-go** until resolved.

| Step | Pass condition | Current state |
| --- | --- | --- |
| Maintenance route handoff | All three hostnames can move to maintenance and back, with public routing checked after each assignment | rehearsed on a test hostname 2026-12-26 |
| Snapshot upload | Full production export passes the script dry run and every uploaded object reads back with matching SHA-256 | open |
| v2.7 write freeze and prompt | v2.7 is published and deployed before the freeze window | open |
| Apex `/api/*` forwarding | `gfc-marketing` no longer sends `/api/*` to the old `gfc-production` Worker (change held until cutover) | open |
| Stripe webhook destination | Live endpoint points at `app.gfcweather.com`, the v3 Worker holds its signing secret, and the old beta endpoint is disabled | open |

## Before the window

1. **Approve.** The release owner sets the window and approves the run.
2. **Fill in the incident gates** below.
   - **Premium trial.** Merge the held Premium trial production switch only with the owner-approved v3 release, before cutting `stable/3.x`. It sets `PREMIUM_TRIAL_ENABLED=true` in `cloudflare/wrangler.production.clerk-d1.jsonc` and makes the default marketing build show the trial. Confirm both before the release. The production deploy applies D1 migrations `0011_premium_trials.sql` and `0012_premium_trial_reminder_delivery.sql` before deploying the Worker.
   - **Feature switches first.** Year in Forecasting ships as part of v3 (owner decision 2026-12-27): no separate release and no 2.x backport. It stays off on open beta. Merge its production switch (draft #2492) only with the owner-approved v3 release, before cutting `stable/3.x`.
   - **Custom products.** Merge the v3 custom products switch with the owner-approved release, before cutting `stable/3.x`. Verify `CUSTOM_PRODUCTS_HOSTED_ENABLED` is `"true"` in `cloudflare/wrangler.production.clerk-d1.jsonc`. Creating and editing still require Premium. The cutover write freeze is separate and unchanged.
3. **Create the stable line.** `clerk-d1` releases are refused unless the run ref is `stable/**`. Run Prepare Main Stable Promotion, merge its PR, then Bootstrap Stable Release Line to create `stable/3.x` (see [release-ops.md](../agents/release-ops.md)). Desktop is excluded from the v3 freeze and release gates. It remains Desktop Beta only; no stable 3.x desktop build will be published.
4. **Set the hostname.** Replace `SET_PRODUCTION_CLERK_D1_HOSTNAME` in `cloudflare/wrangler.production.clerk-d1.jsonc` with `app.gfcweather.com`. It appears three times: the route pattern, `PUBLIC_ORIGIN` and `CORS_ALLOWED_ORIGINS`. Make the change on `main` and on `stable/3.x`. `scripts/resolve-production-auth-backend.mjs` refuses `clerk-d1` while the placeholder remains.
5. **D1.** Create or confirm the `gfc-production` database and the `PRODUCTION_D1_DATABASE_ID` secret. `scripts/prepare-production-clerk-d1-config.mjs` injects the id into `cloudflare/wrangler.production.clerk-d1.generated.jsonc`. It does not set the hostname.
6. **R2.** Confirm the `gfc-production-firestore-migration-snapshot` and `gfc-production-tstm` buckets exist.
   - **Auto-TSTM.** With the owner's OK, set the repository variable `TSTM_PRODUCTION_PUBLISH_ENABLED=true`, run `tstm-ingest.yml` once, and require the `publish-production` job to log `written` for day 1 and day 2. An access error means the R2 token needs object read and write on `gfc-production-tstm`. After the deploy, `/api/capabilities/status` must report Auto-TSTM available and `/api/tstm/status` must show both days.
7. **GitHub.** Confirm `PRODUCTION_CLERK_PUBLISHABLE_KEY`, `PROD_STRIPE_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_ANNUAL_STANDARD`, `ADMIN_UID_ALLOWLIST`, the Cloudflare and Sentry secrets, and owner approval on the `production-promote` environment. The `PRODUCTION_SIGNIN_BANNER` variable controls the sign-in notice banner (`deploy/signin-notice-banner.json`).
8. **Clerk secrets, set by hand.** The production workflow does **not** upload `CLERK_SECRET_KEY`, `CLERK_JWT_KEY` or `CLERK_WEBHOOK_SIGNING_SECRET` (nor `ADMIN_CLERK_ID_ALLOWLIST`). They must be on the `gfc-production-clerk-d1` Worker before it takes traffic:

   ```bash
   wrangler secret put <NAME> --name gfc-production-clerk-d1
   ```

   Checked by name on 2026-12-26: `CLERK_SECRET_KEY` and `CLERK_JWT_KEY` are set; `CLERK_WEBHOOK_SIGNING_SECRET` and `ADMIN_CLERK_ID_ALLOWLIST` are **not**. Values were not read.
9. **Full scheduled outage (decided Dec 25).** Everything goes offline behind the maintenance page, old and new, until the move is verified. Announce it as scheduled downtime. Follow the [maintenance handoff](#scheduled-outage) steps near the end of this runbook.

### Stop the old system, in this order

1. **Block old publishing.** `gh workflow disable deploy-main-to-vps.yml`. This stops both release-triggered and manual old deploys, which would otherwise bring back the old Worker and API. Check that no run of it is queued or waiting for approval, and cancel any that is. Leave `release-stable.yml` enabled; v3 is published with it.
2. **Put up the maintenance page** on all three hostnames. This takes them away from `gfc-production` and `gfc-marketing`. Keep both Workers deployed for the fallback. Domain steps were rehearsed on a test hostname.
3. **Stop both old APIs:** `pm2 stop gfc-analytics gfc-staging-analytics`, then `pm2 save` so a restart of the host does not start them again. Confirm with `pm2 status`.
4. **Deploy the Firestore freeze rules** ([write freeze runbook](cutover-write-freeze.md)). Still required: tabs that are already open, and installed desktop apps, write straight to Firestore and never see the maintenance page. Keep these rules after a successful move.

Stripe events sent while the APIs are down fail and are retried. After D1 is live, let Stripe retry, then resend the ones still failed. Stripe retries for about three days, so end the window well before that.

## Go/no-go sequence

### 1. Stop every old writer

Follow the maintenance handoff steps under [Scheduled outage](#scheduled-outage). `pnpm run test:firestore-freeze` must have passed on the release commit.

**No-go** if either old API still answers, or a test account can still write to Firestore.

### 2. Export

```bash
node server/export-firestore-beta-snapshot.mjs --output <private-directory-outside-repo> [--include-emails <file>]
```

Require `complete: true` in `manifest.json`. Record the document and user snapshot counts, the `full-snapshot.jsonl` line count and its SHA-256 in the private release log. **No-go** on any skipped profile, malformed cycle, account failure or unmatched include address.

Check the manifest against the full snapshot:

```bash
EXPECTED_BETA_FIREBASE_PROJECT_ID=<project-id> node scripts/verify-beta-snapshot-manifest.mjs manifest <manifest.json> <full-snapshot.jsonl> <hashes-out>
```

Compare entitlement counts before the switch and again after the D1 import using local JSONL exports only:

```bash
node scripts/check-entitlement-sync.mjs <firestore-entitlements.jsonl> <d1-entitlements.jsonl>
```

Create the Firestore input from the snapshot with `jq` (the snapshot records use `path` and `data` fields):

```bash
jq -c 'select(.path | startswith("userEntitlements/")) | .data' <full-snapshot.jsonl> > <firestore-entitlements.jsonl>
```

For D1, load the SQL backup into a disposable local SQLite file, then export only `data_json` from the entitlement table. Do not use a remote D1 command for this count:

```bash
sqlite3 <local-d1-copy.db> < <d1-backup.sql>
sqlite3 -json <local-d1-copy.db> 'SELECT data_json FROM user_entitlements ORDER BY user_id;' | jq -c '.[] | .data_json | fromjson' > <d1-entitlements.jsonl>
```

Each line must be one entitlement object, or a D1 row with `data_json` containing that object. The check reads both files and prints only total and `premiumActive` counts. Keep the exports outside the repository. Run it before the switch against the Firestore export and the current D1 state, then after the switch against fresh exports. It is a count comparison, not proof that individual accounts match; investigate any count difference using the approved private release process.

### 3. Upload the snapshot and verify it

Run the script first in dry-run mode (the default) against the completed, unfiltered export. Record its `Export sha256` in the private release log and compare its account count and `full-snapshot.jsonl sha256` with the approved inventory and export record. The script checks the manifest and project, document count, account file set and identity fields. It does not check the Worker's per-account or per-cycle import size limits; use the [migration rehearsal](../../cloudflare/migration-rehearsal/README.md) results for those limits.

After owner approval and Cloudflare sign-in, upload using the exact digest from the dry run:

```powershell
node scripts/upload-production-snapshot.mjs --snapshot C:\private\gfc-production-snapshot --project <production Firebase project id> --upload --wrangler <path-to-pinned-wrangler.js> --expected-sha256 <Export sha256 from dry run>
```

The script uploads data, reads each object back and checks its SHA-256, then publishes `manifest.json` last. **No-go** unless it reports `Uploaded and verified` and the recorded counts and digest match. See [production snapshot upload](production-snapshot-upload.md) for export, dry-run, undo and cleanup steps.

There is no bulk loader into D1. `cloudflare/beta-user-migration.mjs` imports one account at that person's first Clerk sign-in, reading `by-email/<sha256 of the normalized email>.json` and `manifest.json` from the `FIRESTORE_SNAPSHOT` bucket. Consequences:

- People who never sign in have no data in D1. Keep the snapshot for 12 months, or delete an account's copy sooner on request (decided Dec 25).
- Total counts cannot be reconciled right after cutover. Check sample accounts, including cycles and nested records, after they sign in.
- Password hashes are not imported.

### 4. Release and deploy v3

Run Release | Stable **from `stable/3.x`** with `auth_backend=clerk-d1`. It calls `deploy-production-clerk-d1.yml`, which waits for owner approval, then:

1. Builds the client with `VITE_PRODUCTION_AUTH_BACKEND=clerk-d1`.
2. Exports D1 to `gfc-production-firestore-migration-snapshot/d1-backups/<version>-<run>-<attempt>.sql`, downloads it again and compares the bytes.
3. Lists and applies the D1 migrations.
4. Deploys the Worker with its secrets file.
5. Runs `scripts/smoke-test-beta-site.mjs` against the configured hostname and expected version.

The GitHub Release stays a draft until the deploy succeeds. The D1 backup protects D1 only; it does not import Firestore data.

**No-go** on a failed backup, migration or smoke check.

This workflow does not build or deploy `gfc-marketing`. The marketing site is rebuilt and deployed during the [domain take-over](#domain-take-over-and-fallback).

### 5. Check the live app

Check that `/api/billing/config` on the v3 Worker returns `premiumTrialEnabled: true` (use the maintenance bypass while maintenance is up). The signed-in account page should offer the Premium trial to an eligible account.

Sign in with a migrated test account. Check reads and writes, saved cycles, premium status, billing portal, and that the Clerk endpoint `https://app.gfcweather.com/api/webhooks/clerk` is configured with `user.deleted` (dashboard state **UNVERIFIED**). The smoke test does not cover these.

### 6. Move Stripe delivery and drain held events

The handler is `POST /api/billing/webhook`. It verifies the signature and records event ids in the D1 `stripe_events` table, so a repeated event is handled once.

Read from the live Stripe dashboard on 2026-12-26 (nothing changed): two live endpoints are enabled, both with the same event types and both served by the VPS:

- `https://gfc.weatherboysuper.com/api/billing/webhook` (current production)
- `https://beta-gfc.weatherboysuper.com/api/billing/webhook` (old beta hostname)

There is no live endpoint for `app.gfcweather.com` yet. At cutover, with the owner's OK:

1. Edit the production endpoint's URL to `https://app.gfcweather.com/api/billing/webhook`. Editing the URL keeps its signing secret.
2. Confirm the v3 Worker's `STRIPE_WEBHOOK_SECRET` (from the `PROD_STRIPE_WEBHOOK_SECRET` GitHub secret) is that endpoint's secret. This is **UNVERIFIED** until a real delivery succeeds.
3. Disable the old beta endpoint.

After D1 data is verified, check delivery with a real event. Let Stripe retries arrive, then resend remaining failed events from the dashboard. Do not resend before D1 is ready. Stripe retries for about three days, so keep the window well inside that. To roll back, restore the old URL and re-enable the beta endpoint.

Before the VPS is shut down (#1914), check that nothing else still depends on it: the old hostnames, redirects and marketing `/api/*` forwarding.

### 7. Finish the client transition

The please-update prompt and 2.x write freeze are merged and released as v2.7 (#2453). The v2.7 production deploy still waits for owner approval. Before the freeze window, verify the production VPS and frontend run v2.7 and confirm a frozen test account gets the prompt. Also tell users how to get back into their accounts; any user notice needs the owner's OK. `stable/2.x` ends 30 days after the v3 release.

## Accounts with an unverified email

Some Firebase password accounts never verified their email. The export includes them, and the v3 Worker matches an account by the email Clerk has **verified**, not by the old Firebase flag. So:

- Anyone who can receive mail at their old address signs up with that address, enters the Clerk code, and their data is imported. No extra step.
- Anyone who cannot (mistyped or lost address) gets an empty new account. Nothing is lost: their data stays in the snapshot. Recovery is manual and needs the release owner: confirm the person owns the old account by some other means, then decide whether to move that snapshot. There is no tool for this; do not edit snapshot files by hand without one, because the manifest and identity checks will refuse the import.
- The user notice (needs the owner's OK before sending) should say: "Sign up with the same email address as before. Can't get mail there? Contact us before creating a new account."

The count of affected accounts is kept in the private release log, not in this repository.

## Paid users

Stripe ids move with the account, but the premium flag does not: the v3 Worker restores it from Stripe at first sign-in. Beta overrides carry over. **No-go** unless `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are confirmed on the production Worker (names only), and at least one paid test account shows premium after sign-in.

## Incident gates

| Gate | Value |
| --- | --- |
| Alert owner and backup | Alert the release owner. No backup owner. |
| Where errors are watched | Sentry. Create the alert rules listed below by hand before the window. Worker error events and frontend errors can be inspected in Sentry. |
| Error rate and latency thresholds | Abort if more than 2% of requests fail, or p95 request latency exceeds 3 seconds, for 10 minutes. The Clerk+D1 Worker attempts one low-cardinality Sentry transaction for every `/api` response, including webhook and internal API routes. Each transaction contains the fixed name `Worker API request`, numeric status and duration measurements, a status-class tag, a `route` tag (the method and matched route pattern, or `unknown`), and a `health_check` tag (`yes` for the three GET uptime routes). Sampling is 100%; delivery is best effort and Sentry must ingest the transactions for these thresholds to work. Frontend tracing remains sampled at 10%. |
| Failed sign-in, migration and webhook thresholds | Abort for any paid account without premium, any failed account migration, or 3 failed Stripe deliveries in a row. Migration refusals and unexpected migration failures attempt Sentry error events. Refusals include snapshot configuration, linked-email, identity, quota and data errors. A response status alone does not identify a migration, because transactions omit the request path. Check migration responses directly and treat any failed migration response as a failed migration. Sentry records invalid presented Clerk tokens, Stripe webhook signature or processing errors, and paid-entitlement mismatches when those paths report them. It cannot verify all sign-ins or compare every paid account with its entitlement. Check Clerk and Stripe dashboards and account state directly. |
| Log retention and privacy handling | Use Sentry's default retention. Error events contain a scrubbed exception type and message, source tag, optional safe error code, and configured environment and release. Transactions contain only the fixed name, status class, route pattern, health-check flag, status and duration. The route is the matched pattern such as `GET /api/cloud-cycles/:id`, never the raw path, ID or query string; unmatched paths share `unknown`. The Worker sends no request path, headers, body, cookie, email, token, user id, Stripe customer id, subscription id or other account id. Reporting is best effort and must not delay or change an API response. |
| Soak period and rollback triggers | Soak for 72 hours. Freeze writes immediately on data loss, wrong-account data, or broken billing. |

Create these Sentry alert rules by hand. This runbook does not claim they already exist:

- Create an issue alert for new Worker error events and frontend errors. Set the release owner's notification target in Sentry.
- Create an issue alert for Worker error events tagged `service:gfc-beta-worker` and `source:migration-refused` or `source:migration-failed`. These cover reported refusal and failure classes, but cannot identify which account failed.
- Create an issue alert for Worker events tagged `service:gfc-beta-worker` with any of these `source` values: `stripe-webhook-signature-invalid`, `stripe-webhook-processing-failed`, `stripe-entitlement-refresh-non-premium`, `stripe-entitlement-refresh-failed`, `stripe-entitlement-webhook-non-premium` or `stripe-entitlement-webhook-write-failed`.
- Create a metric alert for the Worker API transaction's 5xx rate above `0.02` for 10 minutes, filtered to `service:gfc-beta-worker` and `transaction:Worker API request`. Use the `status_class` tag and count all Worker API transactions as the denominator.
- Create a metric alert for p95 `http.server.duration` above `3000` milliseconds for 10 minutes, filtered to `service:gfc-beta-worker`, `transaction:Worker API request` and `!health_check:yes`. Without it, the uptime monitors' three-minute GET checks are counted in the same p95 as user API calls.
- Create frontend failure-rate and p95 latency alerts only if the available sampled frontend transactions support them. They represent the sampled frontend transactions, not all app requests.

Sentry cannot count consecutive failed Stripe deliveries, prove that every migration response was observed, or measure overall paid-account entitlement correctness. Its Worker error events are best effort. Use Stripe delivery history, direct migration response checks, Clerk sign-in data and paid-account checks for those gates. The Sentry alerts above do not replace those checks.
## Abort and rollback

**Before D1 takes real user writes (fallback to the old system):** keep the maintenance page up until the old system works again.

1. Restore the live Firestore rules from `main`.
2. `pm2 start gfc-analytics gfc-staging-analytics`, `pm2 save`, and check health.
3. Give `app.gfcweather.com` back to `gfc-production` and the other two hostnames to `gfc-marketing`, replacing the maintenance page. If the v3 marketing site was already deployed, first restore the previous marketing Worker version or rebuild and deploy the previous marketing site, so the pricing page does not advertise a trial that the old system does not offer.
4. `gh workflow enable deploy-main-to-vps.yml`.
5. Restore the Stripe endpoint if it was changed, then confirm held events deliver and resend any failed ones.

Never send traffic to both databases.

**After D1 takes real writes:** Firestore is no longer the source of truth and there is no return. Fix forward. Freeze the Worker first if needed, and resume writes only after the repair is checked:

```bash
wrangler secret put GFC_WRITE_FREEZE --config <worker config>   # value: true
```

- **Code fault:** roll the Worker back, keeping D1: `wrangler rollback --config cloudflare/wrangler.production.clerk-d1.generated.jsonc`. The first deploy has no earlier version to roll back to, so fix forward.
- **Data fault:** restore from the verified backup with `wrangler d1 execute gfc-production --remote --file <backup.sql>` only with the release owner's approval of the data loss and replay consequences. Loading a full export over an existing database is **UNVERIFIED** and likely needs an empty database first.

**The rollback has not been exercised against a live production Worker or database.** Before the window, the release owner must approve a rehearsal using a non-production Worker and a scratch D1 database. Never use production credentials or user data for this rehearsal.

### Worker rollback rehearsal

1. Deploy two harmless revisions to a non-production Worker, each with a distinct version marker. Confirm the second revision is active.
2. Roll back using the same Wrangler version and config format intended for cutover:

   ```bash
   wrangler rollback --config <non-production-worker-config>
   ```

3. Confirm the first marker is active and the Worker health check passes. Record the Worker name, Wrangler version, command output, and check result in the private rehearsal log. If the installed Wrangler CLI does not support this command/config combination, record the supported dashboard or CLI procedure and rehearse that instead.

### D1 restore rehearsal

This rehearsal uses Wrangler's local SQLite-backed D1 database only. Do not add `--remote`, use a deployed config, or use credentials. A Wrangler config is required so D1 has a declared binding. `d1 export` does not accept `--persist-to`; give each database its own temporary `--cwd` so export and execute use the same isolated `.wrangler/state` directory. Keep the full export and config outside the repository.

The restore target must be genuinely empty. Do not apply migrations to it first. A full D1 export includes the schema and `d1_migrations` rows, so pre-applying migrations makes import fail with a duplicate migration id.

Run from the repository root in PowerShell. These commands were verified with Wrangler 4.177.0:

```powershell
$temp = Join-Path $env:TEMP ('gfc-d1-restore-' + [guid]::NewGuid().ToString('N'))
$sourceCwd = Join-Path $temp 'source'
$restoreCwd = Join-Path $temp 'restore-empty'
$config = Join-Path $temp 'wrangler.jsonc'
$backup = Join-Path $temp 'synthetic-export.sql'
New-Item -ItemType Directory -Path $sourceCwd, $restoreCwd | Out-Null
$migrations = (Resolve-Path 'cloudflare/migrations').Path.Replace('\','/')
$main = (Resolve-Path 'cloudflare/beta-clerk-d1-worker.mjs').Path.Replace('\','/')
@"
{
  "`$schema": "https://unpkg.com/wrangler@4/config-schema.json",
  "name": "gfc-local-restore-rehearsal",
  "main": "$main",
  "compatibility_date": "2026-09-29",
  "d1_databases": [
    { "binding": "DB", "database_name": "gfc-restore-source", "database_id": "00000000-0000-0000-0000-000000000001", "migrations_dir": "$migrations" },
    { "binding": "RESTORE_DB", "database_name": "gfc-restore-target", "database_id": "00000000-0000-0000-0000-000000000002", "migrations_dir": "$migrations" }
  ]
}
"@ | Set-Content -LiteralPath $config -Encoding utf8

pnpm dlx wrangler@4 --version
pnpm dlx wrangler@4 d1 migrations apply gfc-restore-source --local --cwd $sourceCwd --config $config --force
pnpm dlx wrangler@4 d1 execute gfc-restore-source --local --cwd $sourceCwd --config $config --command "INSERT INTO users (clerk_id,email,email_verified,created_at,updated_at) VALUES ('restore-sentinel','sentinel@example.invalid',1,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z');"
pnpm dlx wrangler@4 d1 export gfc-restore-source --local --cwd $sourceCwd --config $config --output $backup
if (!(Test-Path -LiteralPath $backup) -or (Get-Item -LiteralPath $backup).Length -eq 0) { throw 'D1 export is missing or empty' }
Get-FileHash -LiteralPath $backup -Algorithm SHA256

# Prove the target has no prior database state. Do not run migrations here.
pnpm dlx wrangler@4 d1 execute gfc-restore-source --local --cwd $sourceCwd --config $config --command "INSERT INTO users (clerk_id,email,email_verified,created_at,updated_at) VALUES ('after-backup','after@example.invalid',1,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z');"
pnpm dlx wrangler@4 d1 execute gfc-restore-target --local --cwd $restoreCwd --config $config --file $backup
```

Compare row counts for every application table, plus `d1_migrations`, by querying each table in both databases. For example:

```powershell
pnpm dlx wrangler@4 d1 execute gfc-restore-source --local --cwd $sourceCwd --config $config --json --command "SELECT COUNT(*) AS row_count FROM users;"
pnpm dlx wrangler@4 d1 execute gfc-restore-target --local --cwd $restoreCwd --config $config --json --command "SELECT COUNT(*) AS row_count FROM users;"
pnpm dlx wrangler@4 d1 execute gfc-restore-target --local --cwd $restoreCwd --config $config --json --command "SELECT clerk_id FROM users ORDER BY clerk_id;"
pnpm dlx wrangler@4 d1 export gfc-restore-source --local --cwd $sourceCwd --config $config --no-data --output (Join-Path $temp 'source-schema.sql')
pnpm dlx wrangler@4 d1 export gfc-restore-target --local --cwd $restoreCwd --config $config --no-data --output (Join-Path $temp 'target-schema.sql')
Get-FileHash (Join-Path $temp 'source-schema.sql'), (Join-Path $temp 'target-schema.sql') -Algorithm SHA256
```

**Verified locally on 2026-12-25 with Wrangler 4.177.0:** the 12,723-byte export was created with SHA-256 `3E9E976224E7F3F7A63C10794A8A2CFBF5D162C0A41B394CFBD9B39B3B7E8362`. Schema-only exports were each 11,154 bytes and both had SHA-256 `07AA7B13E18BA9E7071E9B44ED1B40112E9A98980AFEADB1AE2F1B42597C18A4`. Counts were `users` 2 in source and 1 in restored target; `user_settings`, `user_entitlements`, `user_metrics`, `cloud_cycles`, `workflow_awareness`, `custom_products`, `stripe_events`, `billing_cleanup_queue`, `product_metric_events`, `user_records`, `tstm_status_sync_locks`, `deleted_snapshots`, `deleted_account_billing`, `share_links`, and `share_link_reports` were 0 in both; `d1_migrations` was 10 in both. The source had `after-backup` and `restore-sentinel`; the target had only `restore-sentinel`. This confirms the target contains the backup state.

The earlier attempt had no Wrangler config, so Wrangler could not resolve the D1 binding. It also used a restore target that was not empty. The prior runbook additionally passed `--persist-to` to `d1 export`, which Wrangler 4.177.0 rejects; separate `--cwd` directories fix that mismatch. This rehearsal verifies only a local import into an empty local database. It does not cover remote restore; see the remote restore test below, which covers an empty throwaway database only. **Production-sized remote restore remains unverified.** It does not verify overwriting a database with newer writes.

**OWNER TO DECIDE:** whether a post-D1 data fault permits losing writes newer than the backup, and whether restoration must target a new database followed by a controlled binding switch. Do not restore over a database with newer writes until that decision is recorded. Loading a full export over an existing database remains unverified.

**Resume writes** only after the repair is done and checked:

```bash
wrangler secret delete GFC_WRITE_FREEZE --config <worker config>
```

#### Remote restore test (run 2026-12-26, owner approved)

Run against a throwaway remote database `gfc-scratch-restore` with synthetic data only: apply all 10 migrations, insert 5 users with settings, entitlements, metrics and 20 cloud cycles (about 1 MB), `wrangler d1 export --remote`, delete the database, create it again empty, then `wrangler d1 execute --remote --file backup.sql --yes`. The import took 4 seconds. Row counts, payload byte total, settings text (with quotes and semicolons), triggers (14), indexes (32) and migration rows (10) matched exactly. The database was deleted afterwards. Not covered: production-sized data, the R2 copy of the backup, and restoring over a database that already has tables.

## Scheduled outage

### Maintenance page

`cloudflare/maintenance/` is a separate Worker with custom domains for `app.gfcweather.com`, `gfcweather.com` and `www.gfcweather.com`. It returns 503, `Retry-After: 300` and `Cache-Control: no-store` on every route. API and version paths receive JSON; browser paths receive HTML.

Set `BYPASS_SECRET` as a Worker secret at deploy time with `wrangler secret put BYPASS_SECRET --config cloudflare/maintenance/wrangler.jsonc`. Never put the value in source, logs or this runbook. The owner sends `X-GFC-Maintenance-Bypass` with that exact value. When configured and matched, the maintenance Worker forwards the original request to service binding `CUTOVER_APP` (`gfc-production-clerk-d1`). Without the secret, or on mismatch, it returns maintenance 503. This tests the new app Worker directly and does not test public routing through the hostname.

### Domain move rehearsal (needs the owner's OK before any step)

Uses one throwaway hostname, `maint-test.gfcweather.com`, and two throwaway Workers. No production Worker, hostname, database or user data is touched.

| # | Change in Cloudflare | How to undo |
| --- | --- | --- |
| 1 | Deploy Worker `gfc-rehearsal-app` (returns a fixed "app" text) with custom domain `maint-test.gfcweather.com`. Cloudflare adds the DNS record and certificate. | `wrangler delete --name gfc-rehearsal-app` |
| 2 | Deploy Worker `gfc-rehearsal-maint` (copy of `cloudflare/maintenance/`, only this hostname, no service binding) claiming the same hostname. Record whether Wrangler moves it, asks, or refuses. | Redeploy step 1's Worker on the hostname |
| 3 | If step 2 refuses: in the dashboard, Workers & Pages, `gfc-rehearsal-app`, Settings, Domains & Routes, remove the hostname, then repeat step 2. | Add the hostname back on the same screen |
| 4 | Move the hostname back to `gfc-rehearsal-app` the same way, and time the gap. | Same as above |
| 5 | Cleanup: delete both Workers, then confirm the `maint-test` DNS record and custom domain are gone. | Nothing to restore |

After every move, open `https://maint-test.gfcweather.com`: expect the fixed app text on `gfc-rehearsal-app`, and a 503 with `Cache-Control: no-store` on `gfc-rehearsal-maint`.

Record the exact commands, output, public responses and gap length here before the outage window.

#### Result (run 2026-12-26, owner approved, Wrangler 4.177.0)

Commands, run non-interactively from a scratch folder outside the repo:

| Step | Command | Public response afterwards |
| --- | --- | --- |
| 1 | `wrangler deploy --config app.jsonc` | 200 `app` |
| 2 | `wrangler deploy --config maint.jsonc` (same hostname) | 503, `Cache-Control: no-store`, maintenance JSON on `/api/health` |
| 4 | `wrangler deploy --config app.jsonc` | 200 `app` |
| 5 | `wrangler delete --name gfc-rehearsal-maint --force`, then `gfc-rehearsal-app` | Workers gone; hostname has no A or AAAA record |

- Each deploy exited 0 and printed `maint-test.gfcweather.com (custom domain)`. Wrangler **did not ask or refuse**: it moved the hostname from the other Worker on its own, so step 3 was not needed.
- Polled about every 1.4 seconds during steps 2 and 4: the response went straight from 200 to 503 and back, with no failed request seen.
- **Caution:** because the takeover is silent, any deploy of a config that lists a production hostname takes it, including an old workflow run during the outage. Keep the old deploy workflow disabled.
- Not covered: moving the apex and `www` themselves, and a moved hostname while clients hold open connections.

### Domain take-over and fallback

Custom domains can belong to only one Worker. `cloudflare/wrangler.production.jsonc` assigns `app.gfcweather.com` to `gfc-production`; `cloudflare/wrangler.marketing.jsonc` assigns apex and `www` to `gfc-marketing`. The production Clerk+D1 workflow deploys the route declared in `wrangler.production.clerk-d1.generated.jsonc`, derived from the source config, so it will attempt to claim `app.gfcweather.com`.

A disposable hostname in the same account moved between two Workers with a plain `wrangler deploy` of the destination config (see the rehearsal result above). No separate detach step was needed.

Planned handoff, after the command sequence is verified:

1. Deploy `gfc-maintenance` with the three routes and set `BYPASS_SECRET` out of band. Verify each public hostname returns 503 for `/`, `/api/health` and `/version.json`.
2. For each destination Worker, deploy the destination config; Wrangler moves the hostname from `gfc-maintenance`. `gfc-production-clerk-d1` takes `app.gfcweather.com`; `gfc-marketing` takes `gfcweather.com` and `www.gfcweather.com`. Check public routing after each assignment. No gap was seen in the rehearsal.
   - Before deploying `gfc-marketing`, use the released v3 commit with dependencies installed, and confirm that its `APP_WORKER` binding points to `gfc-production-clerk-d1` (#2486). From the repository root, run `PREMIUM_TRIAL_ENABLED=true pnpm run marketing:build` in Bash. In PowerShell, run `$env:PREMIUM_TRIAL_ENABLED = 'true'` and then `pnpm run marketing:build`. Confirm `marketing/dist/pricing/index.html` contains **Try for Free**, then run `wrangler deploy --config cloudflare/wrangler.marketing.jsonc`. After the handoff, check `https://gfcweather.com/pricing/` for the same button.
   - To hide the trial later, set `PREMIUM_TRIAL_ENABLED` to `"false"` in the v3 production Worker config and redeploy that Worker. Rebuild the marketing site with `PREMIUM_TRIAL_ENABLED=false` and redeploy `gfc-marketing`.
3. If cutover fails, re-deploy maintenance with its routes; it takes the hostnames back. Verify 503 and no-store again. Keep `gfc-production` and `gfc-marketing` deployed for the fallback path.

The bypass binding target and local response behavior are covered by tests; the live transfer was verified on a disposable hostname only.
