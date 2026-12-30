# Beta Clerk and D1 migration

**Status:** Shipped. Every beta deploy uses Clerk+D1. The Firebase beta path and the switch that selected it have been removed. Production remains on Firebase + the VPS.

## What changed

- Added a beta-only Clerk provider for beta builds, covering Clerk's React components, Google One Tap, email/password sign-in, and the Worker API session token. Other build targets continue using Firebase.
- Added a Cloudflare Worker API path backed by D1.
- Added D1 tables for Clerk users, settings, entitlements, metrics, cloud cycles, workflow awareness, custom products, Stripe event idempotency, and user forecast/discussion/verification records.
- Added the beta Firestore snapshot exporter. It requires the configured Firebase project to exactly match `BETA_FIREBASE_PROJECT_ID`, normalizes and hashes email addresses, and writes per-user JSON files with private file permissions. The files are intended for the beta R2 snapshot bucket; no user snapshot is committed to this repository.
- Snapshot JSON converts Firestore timestamps to ISO strings and tags GeoPoint, DocumentReference, and bytes (Buffer) values so their types remain distinguishable in the archival export.
- Added first-request migration. The Worker accepts only a Clerk session with a verified primary email, fetches that email from Clerk's Backend API, matches it to the snapshot, and moves owned records into D1 under the Clerk user ID. The snapshot object is fetched by a hash of that email. Before importing anything, the Worker verifies the R2 migration manifest is complete and lists that email hash, and checks the email and uid stored inside the snapshot. A snapshot whose manifest is missing or incomplete, whose email hash is not listed, whose stored email differs from the verified Clerk email, whose uid fields disagree, or whose legacy uid is already linked to another Clerk account is refused with a 409 and nothing is imported. D1's `users` row records the legacy Firebase UID for continuity with migrated billing metadata; there is no identity mapping table. Migration writes are idempotent, failed attempts can retry, and the R2 snapshot has no automatic expiry.
- The beta deploy applies D1 migrations and deploys the Worker using a generated config containing the database ID. No beta workflow deploys the VPS API.

## Firestore inventory and record scope

Current persistent user records are `userProfiles`, `userSettings`, `userEntitlements`, `userMetrics`, `cloudCycles` and each cycle's `payload/payload`, `users/{uid}/workflowAwareness`, and `users/{uid}/customProducts`. The exporter matches the profile email to the signed-in Clerk email, then includes those account-owned documents. It also converts legacy `userSettings.cloudCycles` records and avoids duplicate cycle IDs when a current `cloudCycles` document exists.

If no snapshot matches the verified Clerk email, first-request migration creates an empty account with `migration_status = 'no_match'` and bootstrap returns a `migrationWarning` that the account starts empty. The Worker never guesses a match under a different email. A user whose email changed since Firebase can recover by signing in with a Clerk account whose verified primary email is the old address: `prepareClerkUser` updates the stored email on that sign-in and the snapshot under the old hash then migrates. Support can use the same verified-email path. Until then the snapshot stays in R2 and nothing is merged or deleted. New Clerk-only accounts see the same warning, worded conditionally, because the Worker cannot tell a changed email from a brand-new account.

The existing application does not have Firestore collections or VPS CRUD endpoints for forecasts, discussions, or verification sessions. Those workflows persist in browser/local application state. The migration adds authenticated D1 CRUD routes for those record types, but there are no existing Firestore records of those types to import. Moving the current local browser data into account-synced D1 records would be a separate product change and is not silently included here.

System-wide Firestore collections such as `adminDailyMetrics`, `adminMetricDedupes`, and Firebase deletion/webhook internals are not user-owned migration data. D1 admin summaries are recalculated from migrated user data; historical daily aggregate rows are not carried over.

## Required Clerk and Cloudflare setup

The external accounts are not provisioned by repository code. Before choosing Clerk+D1 for a release:

1. Create a Clerk application with separate development and production instances. Configure Google with custom credentials and enable Google One Tap. Enable email/password for the beta instance. Add `beta.gfcweather.com` to the beta Clerk instance; `app.gfcweather.com` is the production app host. Do not put production credentials in this beta deployment.
2. Configure the beta Clerk instance's authorized party for `https://beta.gfcweather.com`. In Cloudflare Worker secrets, set `CLERK_SECRET_KEY` and the PEM public key as `CLERK_JWT_KEY`. Add the Clerk development publishable key as the GitHub Actions secret `BETA_CLERK_PUBLISHABLE_KEY`. `CLERK_AUTHORIZED_PARTIES` defaults to the beta domain; set it only if Clerk issues beta sessions for another known origin.
3. Create the beta-only D1 database named `gfc-beta` and the R2 bucket `gfc-beta-firestore-migration-snapshot`. Set the D1 UUID as GitHub Actions secret `BETA_D1_DATABASE_ID`.
4. Set Cloudflare Worker secrets `BETA_INVITE_TOKEN`, `CLERK_SECRET_KEY`, `CLERK_JWT_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`, `STRIPE_SECRET_KEY`, and `STRIPE_WEBHOOK_SECRET` as applicable. Set beta-only Stripe price IDs, `ADMIN_CLERK_ID_ALLOWLIST` or the legacy UID allowlist, the invite path, and `SENTRY_BROWSER_DSN` in Worker vars/secrets. Hosted custom product create and edit need `CUSTOM_PRODUCTS_HOSTED_ENABLED=true` on the Worker. It is off unless set to exactly `true`; while off those writes return 503, and reads and deletes still work. This mirrors `isCustomProductsHostedEnabled()` in `firestore.rules`. `cloudflare/wrangler.beta.clerk-d1.jsonc` (`gfc-beta`, which serves hosted products today) turns it on, and `cloudflare/wrangler.production.clerk-d1.jsonc` turns it on for v3 production. Creating and editing still require Premium. Configure a Clerk webhook subscribed to `user.deleted` at `https://beta.gfcweather.com/api/webhooks/clerk`; its signed event removes the user's D1 records and queues Stripe customer deletion. A daily Worker cron retries queued Stripe deletions and removes product metric and webhook dedupe events older than 90 days. The Clerk client requires reverification before account deletion. Point only the beta Stripe webhook at `/api/billing/webhook`.
5. Ensure the Clerk dashboard email/password flow requires a verified primary email. The Worker checks the Clerk Backend API's primary address verification state on authenticated requests.

Firebase password hashes are not imported into Clerk by this implementation. Users who choose email/password will set a Clerk password during sign-up/reset; Google sign-in continues through Clerk's Google connection. Existing user-owned data is linked by verified email on first Clerk API request.

## Snapshot export and upload

Beta and production share one Firebase project, so export only the beta testers' accounts. Put their sign-in emails in a private text file, one per line (blank lines and `#` comments are ignored; emails are trimmed and lowercased, the same normalization the per-user hash uses). Install the `server` package dependencies, then export using a Firebase Admin service account for that project:

```powershell
$env:FIREBASE_ADMIN_PROJECT_ID = '<Firebase project id>'
$env:BETA_FIREBASE_PROJECT_ID = '<same Firebase project id>'
$env:FIREBASE_ADMIN_CLIENT_EMAIL = '<service account email>'
$env:FIREBASE_ADMIN_PRIVATE_KEY = '<service account private key>'
node server/export-firestore-beta-snapshot.mjs --output C:\private\gfc-beta-firestore-snapshot --include-emails C:\private\beta-tester-emails.txt
```

`--include-emails <file>` is optional. With it, `userProfiles` whose email is not on the list are skipped before the missing-email check, and `full-snapshot.jsonl` contains only the included accounts' documents (`userProfiles`, `userSettings`, `userEntitlements`, `userMetrics`, the `users/{uid}` subtree, and owned `cloudCycles` with their subcollections) instead of every collection in the project. The manifest then also records `includeEmailCount`, `excludedProfileCount`, and `unmatchedIncludeEmailHashes` (listed emails with no Firestore profile; those testers simply start fresh in beta). The list file must contain at least one valid email. Without the flag, the exporter keeps its original behavior and snapshots every collection and every profile.

The output directory contains `full-snapshot.jsonl`, hashed per-user JSON files, and `manifest.json`. Confirm `complete: true`, compare document and per-user counts with the expected beta inventory, and investigate each missing-email UID hash before deployment; those accounts remain recoverable from the full snapshot but cannot auto-link by email. On an incomplete export, review hashed account failures and rerun into a new, empty output directory. First-login migration also reads `manifest.json` and refuses a snapshot when the manifest is missing, incomplete, or does not list the sign-in email hash.

Upload to the beta R2 bucket in this order, always with `--remote` (Wrangler 4 `r2 object` commands otherwise write to local Miniflare storage):

1. The full snapshot as the root object: `pnpm dlx wrangler@4.149.0 r2 object put --remote gfc-beta-firestore-migration-snapshot/full-snapshot.jsonl --file <output>/full-snapshot.jsonl`
2. Each hashed per-user file: `pnpm dlx wrangler@4.149.0 r2 object put --remote gfc-beta-firestore-migration-snapshot/by-email/<sha256-of-normalized-email>.json --file <output>/by-email/<sha256-of-normalized-email>.json`
3. `manifest.json` last, so it never advertises an upload that has not finished: `pnpm dlx wrangler@4.149.0 r2 object put --remote gfc-beta-firestore-migration-snapshot/manifest.json --file <output>/manifest.json`

Keep the R2 objects until the maintainer explicitly decides the migration source can be deleted. Securely remove local export files and the email list after upload and validation.

## Beta deployment

Every beta deploy now uses Clerk+D1. The switch that chose between Firebase and Clerk+D1 (the `auth_backend` dispatch input, the `BETA_AUTH_BACKEND` repository variable, and the Firebase beta Worker) has been removed in favour of [releasing-beta.md](../releasing-beta.md): `release-beta.yml` calls the shared `deploy-workers.yml`, which backs up D1, verifies the Firestore snapshot, applies `cloudflare/migrations`, sets the Sentry tunnel secret, and deploys the Clerk+D1 Worker. New D1 writes are not copied back to Firestore, so there is no route back to the Firebase beta. Production release and deploy workflows are not changed.

The workflow smoke check verifies `/api/health` reports `gfc-beta-worker` with D1 available and that `/api/me/bootstrap` rejects an unauthenticated request with 401. After deployment, verify representative sign-in, invite claim, settings, entitlement, cloud-cycle create/list/load/rename/delete, workflow awareness, custom products, billing, and account deletion in beta. Existing snapshots above the new-account cloud-cycle quota retain all records and remain editable, renamable and deletable. Migrated cloud cycles count toward the new-write quota (#2537), so additional creates in that workspace stay blocked until the account is below quota. Custom-product creates above the migrated count are not blocked yet (#1910). Verify forecast, discussion, and verification remain functional in their existing local persistence flows; the new D1 records API can be exercised independently but is not their current storage path.

Stripe subscription events that carry no Clerk or legacy account metadata and match no known Stripe customer return 503 instead of being acknowledged. The event is not marked completed, so Stripe redelivers it and it can apply after the account is provisioned or migrated. Stripe stops retrying after its own retry window, so an event for a customer that never provisions still needs a manual replay from Stripe.

`invoice.paid` and `invoice.payment_failed` refresh the entitlement from the current Stripe subscription, matching the VPS handler. When the subscription no longer exists at Stripe, the Worker retrieves it and treats `resource_missing` as absent. A late paid invoice for a deleted or deleting account is refunded with the idempotency key `account-deletion-invoice-refund:<invoice id>` and the customer is queued for deletion, also matching the VPS. Deletion writes a `deleted_account_billing` tombstone (migration `0004`) holding the Stripe customer ID, Clerk ID, and legacy uid. The tombstone stays after the cleanup queue flushes, so a paid invoice that arrives days later still matches the deleted account. Failed invoices never refund, because no payment was taken. Invoice metadata from the subscription, including the VPS-era `uid`, resolves through the same Clerk ID, legacy uid, and known-customer paths as subscription events. Unknown invoice accounts return 503 and are not refunded or linked by guess.

## Operational notes and limits

- This repository does not include real Clerk credentials, D1 IDs, R2 contents, or Firebase exports. Those must be provisioned in the beta accounts after v1.8.
- `cloudflare/wrangler.beta.clerk-d1.jsonc` is a template. The release workflow generates a temporary config from `BETA_D1_DATABASE_ID`; the database and R2 bucket must already exist.
- Beta D1 currently disables Auto-TSTM and returns an unavailable response for `/api/tstm/latest`; its server implementation launches a Python/GRIB workflow and is not part of the user-data/auth migration.
- D1 admin summaries contain current totals only; the prior Firestore daily admin history is not migrated.
- There is no switch back to Firebase. New D1 writes are not copied back to Firestore.
- Automatic first-login migration is bounded to 300 cloud cycles, 200 workflow-awareness records, 48 custom products, and 20 MB of serialized account data. Oversized accounts receive a migration error while the R2 snapshot remains available. Review snapshot counts and account sizes before rollout and provide a manual migration path for any account above these limits.
- A local rehearsal of this migration path lives in `cloudflare/migration-rehearsal/`. It generates synthetic accounts, runs them through the snapshot format and first-login migration against a local Miniflare D1 with these migrations, verifies counts and checksums, and replays signed Stripe webhook scenarios. It uses only synthetic data with stubbed Clerk and Stripe calls, needs no credentials or network, and changes no product behaviour. Run it with `pnpm run rehearse:migration`; its focused tests run with `pnpm run test:migration-rehearsal`. It is the starting point for the production rehearsal in #1913.
