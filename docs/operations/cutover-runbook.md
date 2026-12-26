# v3 production cutover runbook

This is the ordered runbook for the v3 switch-over (issues #1909 and #1924, covering #1911, #1913 and #1914). The cutover is one-way.

> **The switch-over needs the release owner's explicit OK.** Nothing in this document authorizes a production action. Do not freeze, deploy, move a domain, change Stripe, Clerk, DNS or Firebase, export real data, or send a user notice without it.

See also the [write freeze runbook](cutover-write-freeze.md), [release workflow](release-workflow.md), [cutover decisions](v3-cutover-decisions.md) and the account and secret inventory (`docs/operations/v3-account-secret-inventory.md`, added separately under #1926). There is no separate staging rehearsal (decided 2026-12-22): beta is the rehearsal, and the cutover needs a working rollback. A local rehearsal with synthetic data is in [`cloudflare/migration-rehearsal/`](../../cloudflare/migration-rehearsal/README.md).

Items marked **UNVERIFIED** or **OWNER TO DECIDE** are open. Each one is a **no-go** until resolved.

## Before the window

1. **Approve.** The release owner sets the window and approves the run.
2. **Fill in the incident gates** below.
3. **Create the stable line.** `clerk-d1` releases are refused unless the run ref is `stable/**`. Run Prepare Main Stable Promotion, merge its PR, then Bootstrap Stable Release Line to create `stable/3.x` (see [release-ops.md](../agents/release-ops.md)). Desktop is excluded from the v3 freeze and release gates. It remains Desktop Beta only; no stable 3.x desktop build will be published.
4. **Set the hostname.** Replace `SET_PRODUCTION_CLERK_D1_HOSTNAME` in `cloudflare/wrangler.production.clerk-d1.jsonc` with `app.gfcweather.com`. It appears three times: the route pattern, `PUBLIC_ORIGIN` and `CORS_ALLOWED_ORIGINS`. Make the change on `main` and on `stable/3.x`. `scripts/resolve-production-auth-backend.mjs` refuses `clerk-d1` while the placeholder remains.
5. **D1.** Create or confirm the `gfc-production` database and the `PRODUCTION_D1_DATABASE_ID` secret. `scripts/prepare-production-clerk-d1-config.mjs` injects the id into `cloudflare/wrangler.production.clerk-d1.generated.jsonc`. It does not set the hostname.
6. **R2.** Confirm the `gfc-production-firestore-migration-snapshot` and `gfc-production-tstm` buckets exist.
7. **GitHub.** Confirm `PRODUCTION_CLERK_PUBLISHABLE_KEY`, `PROD_STRIPE_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_ANNUAL_STANDARD`, `ADMIN_UID_ALLOWLIST`, the Cloudflare and Sentry secrets, and owner approval on the `production-promote` environment. The `PRODUCTION_SIGNIN_BANNER` variable controls the sign-in notice banner (`deploy/signin-notice-banner.json`).
8. **Clerk secrets, set by hand.** The production workflow does **not** upload `CLERK_SECRET_KEY`, `CLERK_JWT_KEY` or `CLERK_WEBHOOK_SIGNING_SECRET` (nor `ADMIN_CLERK_ID_ALLOWLIST`). They must be on the `gfc-production-clerk-d1` Worker before it takes traffic:

   ```bash
   wrangler secret put <NAME> --name gfc-production-clerk-d1
   ```

   Setting a secret before the Worker's first deploy is **UNVERIFIED**.
9. **Old routing. OWNER TO DECIDE.**
   - `gfc-production` owns `app.gfcweather.com` today, and Cloudflare allows one Worker per custom domain. It has to be detached before the new Worker can take the hostname. The exact steps and the resulting gap are **UNVERIFIED**.
   - `gfc-marketing` forwards apex `/api/*` to `gfc-production` through its `APP_WORKER` binding (`cloudflare/wrangler.marketing.jsonc`). That path would still reach the old proxy after the switch.
   - A later run of `deploy-main-to-vps.yml` redeploys `gfc-production` on `app.gfcweather.com` and replaces both VPS API env files with generated values. That would remove `GFC_WRITE_FREEZE`. Do not run it during the freeze. **OWNER TO DECIDE** how to block or guard this deploy before the window.

## Go/no-go sequence

### 1. Freeze every old writer

Follow the order and checks in [cutover-write-freeze.md](cutover-write-freeze.md): freeze the production **and** staging VPS APIs (`GFC_WRITE_FREEZE=true`), deploy the Firestore freeze rules, then wait for in-flight writes. `pnpm run test:firestore-freeze` and `npm test --prefix server` must have passed on the release commit.

**No-go** if any old writer still accepts writes. Stripe events refused during the freeze reach D1 by retry and resend (decided Dec 25, see step 6).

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

**PENDING:** the production snapshot upload script and its instructions are being built under #1913 and are not in the repository yet. Use that reviewed procedure to put the snapshot into `gfc-production-firestore-migration-snapshot`. **No-go** until it is merged and tested.

There is no bulk loader into D1. `cloudflare/beta-user-migration.mjs` imports one account at that person's first Clerk sign-in, reading `by-email/<sha256 of the normalized email>.json` and `manifest.json` from the `FIRESTORE_SNAPSHOT` bucket. Consequences:

- People who never sign in have no data in D1. Keep the snapshot; how long is **OWNER TO DECIDE**.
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

### 5. Check the live app

Sign in with a migrated test account. Check reads and writes, saved cycles, premium status, billing portal, and that the Clerk endpoint `https://app.gfcweather.com/api/webhooks/clerk` is configured with `user.deleted` (dashboard state **UNVERIFIED**). The smoke test does not cover these.

### 6. Move Stripe delivery and drain held events

The handler is `POST /api/billing/webhook`. It verifies the signature and records event ids in the D1 `stripe_events` table, so a repeated event is handled once.

After D1 data is verified, point the live Stripe endpoint at `https://app.gfcweather.com/api/billing/webhook` if it does not already match, and confirm the signing secret belongs to that endpoint. Check delivery with a real event. Drain (decided Dec 25): let Stripe's retries arrive, then resend the remaining failed events from the dashboard. Do not resend before D1 is ready. Stripe retries for about three days, so keep the window well inside that. The live endpoint configuration is **UNVERIFIED**.

### 7. Finish the client transition

Confirm the please-update prompt blocks old cloud features (**PENDING**, #1925), and that users are told how to get back into their accounts. Any user notice needs the owner's OK. `stable/2.x` ends 30 days after the v3 release.

## Paid users

Stripe ids move with the account, but the premium flag does not: the v3 Worker restores it from Stripe at first sign-in. Beta overrides carry over. **No-go** unless `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are confirmed on the production Worker (names only), and at least one paid test account shows premium after sign-in.

## Incident gates

| Gate | Value |
| --- | --- |
| Alert owner and backup | Alert the release owner. No backup owner. |
| Where errors are watched | Sentry. Create the alert rules listed below by hand before the window. Worker error events and frontend errors can be inspected in Sentry. |
| Error rate and latency thresholds | Abort if more than 2% of requests fail, or p95 request latency exceeds 3 seconds, for 10 minutes. The Clerk+D1 Worker attempts one low-cardinality Sentry transaction for every `/api` response, including webhook and internal API routes. Each transaction contains the fixed name `Worker API request`, numeric status and duration measurements, and a status-class tag. Sampling is 100%; delivery is best effort and Sentry must ingest the transactions for these thresholds to work. Frontend tracing remains sampled at 10%. |
| Failed sign-in, migration and webhook thresholds | Abort for any paid account without premium, any failed account migration, or 3 failed Stripe deliveries in a row. Migration refusals and unexpected migration failures attempt Sentry error events. Refusals include snapshot configuration, linked-email, identity, quota and data errors. A response status alone does not identify a migration, because transactions omit the request path. Check migration responses directly and treat any failed migration response as a failed migration. Sentry records invalid presented Clerk tokens, Stripe webhook signature or processing errors, and paid-entitlement mismatches when those paths report them. It cannot verify all sign-ins or compare every paid account with its entitlement. Check Clerk and Stripe dashboards and account state directly. |
| Log retention and privacy handling | Use Sentry's default retention. Error events contain a scrubbed exception type and message, source tag, optional safe error code, and configured environment and release. Transactions contain only the fixed name, status class, status and duration. The Worker sends no request path, headers, body, cookie, email, token, user id, Stripe customer id, subscription id or other account id. Reporting is best effort and must not delay or change an API response. |
| Soak period and rollback triggers | Soak for 72 hours. Freeze writes immediately on data loss, wrong-account data, or broken billing. |

Create these Sentry alert rules by hand. This runbook does not claim they already exist:

- Create an issue alert for new Worker error events and frontend errors. Set the release owner's notification target in Sentry.
- Create an issue alert for Worker error events tagged `service:gfc-beta-worker` and `source:migration-refused` or `source:migration-failed`. These cover reported refusal and failure classes, but cannot identify which account failed.
- Create an issue alert for Worker events tagged `service:gfc-beta-worker` with any of these `source` values: `stripe-webhook-signature-invalid`, `stripe-webhook-processing-failed`, `stripe-entitlement-refresh-non-premium`, `stripe-entitlement-refresh-failed`, `stripe-entitlement-webhook-non-premium` or `stripe-entitlement-webhook-write-failed`.
- Create a metric alert for the Worker API transaction's 5xx rate above `0.02` for 10 minutes, filtered to `service:gfc-beta-worker` and `transaction:Worker API request`. Use the `status_class` tag and count all Worker API transactions as the denominator.
- Create a metric alert for p95 `http.server.duration` above `3000` milliseconds for 10 minutes, filtered to `service:gfc-beta-worker` and `transaction:Worker API request`.
- Create frontend failure-rate and p95 latency alerts only if the available sampled frontend transactions support them. They represent the sampled frontend transactions, not all app requests.

Sentry cannot count consecutive failed Stripe deliveries, prove that every migration response was observed, or measure overall paid-account entitlement correctness. Its Worker error events are best effort. Use Stripe delivery history, direct migration response checks, Clerk sign-in data and paid-account checks for those gates. The Sentry alerts above do not replace those checks.
## Abort and rollback

**Before D1 takes real user writes:** abort with the restore and unfreeze steps in [cutover-write-freeze.md](cutover-write-freeze.md). If the domain was already moved, give `app.gfcweather.com` back to `gfc-production` and restore the Stripe endpoint. Confirm Firestore writes and Stripe retries work. Never send traffic to both databases.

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

1. Create a disposable scratch D1 database and apply the production migrations to it. Use generated rows only.
2. Add a generated sentinel row and record its values. Then export a backup from that scratch database and verify the file is non-empty. Keep the backup outside the repository.
3. Add a second row after the export (it must not appear after restore), then restore into a fresh, empty scratch database:

   ```bash
   wrangler d1 execute <scratch-database> --remote --file <backup.sql>
   ```

4. Query the restored database and compare the expected table counts, confirm the sentinel values are present and the post-backup row is absent. Record the database name, backup hash, command output, and query results in the private rehearsal log. This proves the command path only; it does not establish a safe overwrite procedure for a database with newer writes.

**OWNER TO DECIDE:** whether a post-D1 data fault permits losing writes newer than the backup, and whether restoration must target a new database followed by a controlled binding switch. Do not restore over a database with newer writes until that decision is recorded. Loading a full export over an existing database remains unverified.

**Resume writes** only after the repair is done and checked:

```bash
wrangler secret delete GFC_WRITE_FREEZE --config <worker config>
```

## Scheduled outage

### Maintenance page

`cloudflare/maintenance/` is a separate Worker with custom domains for `app.gfcweather.com`, `gfcweather.com` and `www.gfcweather.com`. It returns 503, `Retry-After: 300` and `Cache-Control: no-store` on every route. API and version paths receive JSON; browser paths receive HTML.

Set `BYPASS_SECRET` as a Worker secret at deploy time with `wrangler secret put BYPASS_SECRET --config cloudflare/maintenance/wrangler.jsonc`. Never put the value in source, logs or this runbook. The owner sends `X-GFC-Maintenance-Bypass` with that exact value. When configured and matched, the maintenance Worker forwards the original request to service binding `CUTOVER_APP` (`gfc-production-clerk-d1`). Without the secret, or on mismatch, it returns maintenance 503. This tests the new app Worker directly and does not test public routing through the hostname.

### Domain take-over and fallback

Custom domains can belong to only one Worker. `cloudflare/wrangler.production.jsonc` assigns `app.gfcweather.com` to `gfc-production`; `cloudflare/wrangler.marketing.jsonc` assigns apex and `www` to `gfc-marketing`. The production Clerk+D1 workflow deploys the route declared in `wrangler.production.clerk-d1.generated.jsonc`, derived from the source config, so it will attempt to claim `app.gfcweather.com`.

**UNVERIFIED:** Wrangler/Cloudflare custom-domain reassignment behavior has not been exercised. Before the outage window, verify the commands below against a disposable hostname in the same account and update this section with the observed output and exact supported detach command. Do not treat a successful code test as proof of Cloudflare routing behavior.

Planned handoff, after the command sequence is verified:

1. Deploy `gfc-maintenance` with the three routes and set `BYPASS_SECRET` out of band. Verify each public hostname returns 503 for `/`, `/api/health` and `/version.json`.
2. For each destination Worker, detach the overlapping hostname from `gfc-maintenance` using the verified Cloudflare/Wrangler route removal operation, then deploy the destination config immediately. `gfc-production-clerk-d1` takes `app.gfcweather.com`; `gfc-marketing` takes `gfcweather.com` and `www.gfcweather.com`. Check public routing after each assignment. This creates a possible brief gap per hostname.
3. If cutover fails, detach each hostname from its destination Worker, then re-deploy maintenance with that hostname. Verify 503 and no-store again. Keep `gfc-production` and `gfc-marketing` deployed for the fallback path.

Until route detachment and reassignment are rehearsed, this remains a no-go. The bypass binding target and local response behavior are covered by tests; live Cloudflare ownership transfer is not verified.
