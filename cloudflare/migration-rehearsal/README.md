# Firestore to D1 migration rehearsal

A local, repeatable rehearsal of the production move from Firestore to
Cloudflare D1 (issues #1910, #1911, #1913, #1924). It uses only synthetic
data generated in this folder. No real user data, credentials, or network
calls are involved. External Clerk and Stripe API calls are stubbed inside
the test process, and the stub throws on any unexpected outbound fetch.

This is a prototype for finding breakage before a production cutover. It
does not change product behaviour. When the rehearsal and the product
disagree, the rehearsal reports the disagreement.

## Run it

```powershell
pnpm run test:migration-rehearsal
pnpm run rehearse:migration -- --seed 20261214 --out .\migration-rehearsal-report.json
```

Options: `--seed N` changes the generated accounts, `--limit N` sign-in
sample size for a faster partial run (webhook and quota phases are skipped
under a limit), and `--out path` writes the full JSON report. Without
`--out` only a summary is printed.

The full run takes a while. Bootstrap runs the real Worker handler in this
Node process against a Miniflare D1 binding, and each D1 statement through
that facade costs tens of milliseconds, so 500 sign-ins take roughly
10 to 20 minutes. Sign-ins run with limited concurrency and a sequential
retry pass for 5xx responses (a failed first-login migration is designed
to retry on the next sign-in). The focused test file runs the same helpers
against a handful of hand-built accounts in well under a minute.

## What the pipeline does

1. `synthetic-users.mjs` generates 500 synthetic legacy accounts: standard
   free users, premium users with pending Stripe sync (subscription active,
   canceled, or missing at Stripe), beta overrides, cloud cycle counts at
   and over the limits (99, 300, 301), cycle payloads at and over the
   750 KB byte limit including a multibyte case, accounts over the 20 MB
   total migration limit, custom products at 16, 20, and 48 and over the
   48 snapshot limit, workflow records at 200 and over, legacy cycles
   stored in settings, duplicate emails, missing emails, changed emails,
   case and whitespace email variants, accounts deleted before or after
   login, sparse profiles, malformed records, Clerk-only users, and
   webhook subjects.
2. The export stage restates the beta exporter's decisions (profile
   classification by normalized email, the 300 cycle, 200 workflow, and
   48 product snapshot limits, legacy cycle conversion and merge). The
   generated snapshot objects match the per-user JSON format written by
   `server/export-firestore-beta-snapshot.mjs`. The exporter module itself
   is not imported because it needs the `server` package dependencies
   (firebase-admin) installed beside its own package.json.
3. Snapshots are keyed by the sha256 email hash the Worker uses for R2
   (`by-email/<hash>.json`). The R2 fixture also serves a `manifest.json`
   listing every exported snapshot hash with `complete: true`, modeling the
   upload after a clean export of those files. The focused tests separately
   prove that a missing, incomplete, or unlisted manifest is refused with 409
   and imports nothing.
4. A local Miniflare D1 database is created and the real files in
   `cloudflare/migrations` are applied statement by statement. The
   Miniflare D1 `exec` helper only accepts one statement per line, so
   `splitSqlStatements` in `rehearse.mjs` splits the files while keeping
   trigger bodies and quoted semicolons intact.
5. Each person signs in through the real Worker fetch handler with a
   synthetic Clerk session token. Clerk profile lookups and Stripe
   subscription reads are answered from the generated data.
6. D1 contents are read back in bulk and compared per user against
   `expected-state.mjs`, which restates the migration transforms
   independently (settings minus legacy cycles, the entitlement whitelist
   and pending-verification build, the Stripe refresh outcome, cycle
   metadata user rewrite, product normalization). Counts and sha256
   checksums are compared for settings, metrics, entitlement, cycles,
   workflow records, and custom products.
7. Post-migration quota probes try to create a cycle, product, and
   workflow record on accounts already at or over the new-account limits.
8. Signed Stripe-style webhook events are replayed against the Worker:
   duplicate delivery, out-of-order and equal-timestamp delivery, unknown
   customers, events arriving before the user has migrated (with Clerk
   metadata and with legacy metadata only), checkout completion, a
   checkout whose Stripe subscription read fails, bad and stale
   signatures, and an event for a deleted account.

Exit code 0 means the actual behaviour matched the predicted behaviour for
every person and webhook scenario. Predicted rejections and predicted
losses are still reported as outcomes and findings. Exit code 1 means
something unexpected happened.

## Characteristics and breakage this rehearsal covers

- Whole-account cliffs. One oversized cycle, a total over 20 MB, or one
  malformed record fails the entire account migration. Nothing is
  imported partially, and the user-facing result is a 409 telling them to
  contact support. There is no manual import path in the product code.
- Exporter drops. Duplicate-email legacy profiles, profiles without an
  email, and accounts over a snapshot limit never produce a per-user
  snapshot. Their data stays only in the full snapshot, which first-login
  migration never reads, so a changed or missing email means a silent
  empty account. Because the real exporter marks such an export
  incomplete, those profiles also block upload of a complete manifest
  until they are resolved or excluded.
- Pending premium can be lost or stuck. A migrated premium user whose
  Stripe subscription lookup fails stays in pending verification, with
  retries throttled to one attempt per 15 minutes per sign-in sequence.
  A lookup that returns a canceled subscription clears the pending flag
  and removes premium.
- Webhook timing. An event that arrives before the user is provisioned
  gets a 503, but its claim row stays in processing, so redeliveries
  inside 10 minutes are turned away as already in progress. A Checkout
  event whose Stripe subscription read fails returns 500 and deletes its
  claim row, so immediate retry works there.
- Quota documentation mismatch. The schema deliberately does not count
  migrated rows against new-write quotas, so accounts over the
  new-account limits can still create new records. The migration research
  doc says creates stay blocked until the account is below quota. One of
  those statements needs to change before production.
- Entitlement field loss. Fields outside the migration whitelist are
  dropped silently. Typed Firestore values inside settings, metrics, or
  workflow data (the exporter's geoPoint, documentReference, and bytes
  tags) migrate verbatim as tag objects.

## Bugs found here and now asserted as regressions

- Snapshot owner and manifest validation (#2121, fixed in #2172). A
  snapshot filed under another account's email hash is refused with 409
  and imports no rows; a missing or incomplete manifest is refused the
  same way. The focused test and the full run assert the refusal.
- Pending Stripe sync after a webhook (#2122, fixed in #2176). A
  webhook-applied entitlement clears the snapshot `pendingStripeSync`
  flag, and the next sign-in adds no Stripe lookup and keeps the webhook
  result. Both paths are asserted.
- Unknown-customer event loss (#2054). A subscription event with no
  account metadata and no known customer returns 503 instead of being
  acknowledged as completed, so the event stays retryable.

## Gaps a production migration still needs

Production today has no export or migration path. The exporter refuses to
run unless the Firebase project matches `BETA_FIREBASE_PROJECT_ID`, and
its include-list mode exists to select beta testers, not to export every
production account. A production run also needs designed answers for
missing-email profiles (the exporter marks the whole export incomplete
when any exist), duplicate legacy profiles, and accounts over the
snapshot limits.

Beyond the export step, production still needs:

- a bulk or admin-driven migration for users who never sign in again,
  a remap path for changed emails and duplicate legacy accounts, and a
  retirement lifecycle for retained snapshots after successful migration
- a write freeze and delta capture protocol (#1924), plus reverse
  reconciliation or an accepted no-rollback decision, because the
  exporter snapshot is point-in-time and writes on the VPS after export
  silently diverge
- a Stripe webhook cutover with replay tooling (#1911), including how
  events processed only by the VPS during the freeze window reach D1
- session invalidation and user communications for the end of Firebase
  sessions (#1913), and a password reset path, since Firebase password
  hashes are not imported
- provisioned production Clerk, D1, R2, and Stripe resources, which the
  repository does not create
- route parity between the VPS API and the Worker (#1910). This
  rehearsal covers migration, the bootstrap path, and the billing
  webhook. It does not compare the two backends route by route, and it
  does not cover forecast, discussion, or verification records (still
  browser-local), historical admin metrics, or Auto-TSTM (unavailable on
  the beta Worker).

## Files

- `synthetic-users.mjs` generates the accounts and simulates export.
- `expected-state.mjs` restates the expected D1 state and checksums.
- `rehearse.mjs` is the runner, the local D1 setup, the external API
  stubs, the quota probes, and the webhook replay. It exports its helpers
  for the focused tests.
- `rehearsal.test.mjs` holds focused scenarios over hand-built accounts.
