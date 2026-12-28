# v3 API parity

Checked against the current working tree on 2026-12-26. The route inventory comes from the `configureApp` registrars in `server/analytics-app.js` and the dispatch table in `cloudflare/beta-clerk-d1-worker.mjs`. "Both-backend test" means a test in `cloudflare/production-api-parity.test.mjs` or `cloudflare/production-api-contract.test.mjs` runs a shared case against both implementations. A route registration or source pin is listed as such, not counted as behavioral parity coverage.

The route audit section below was added on 2026-12-27. It compares what the Worker does with what production runs today, which is `origin/stable/2.x` at `525be4571` (VPS server under `server/`, Firestore for cloud data). The v3 side is `origin/main` at `98ada0a32`.

## Coverage matrix (2026-12-26)

| Route or contract | VPS test | Worker test | Both-backend test | Gap |
|---|---|---|---|---|
| `GET /api/user/settings`, `PUT /api/user/settings` | No API route. Firestore client rules, tested in `tests/firestore.rules.test.mjs` | Worker tests cover settings read/write, validation, sign-in requirement, and account isolation | None | No VPS route or shared route cases. Lapsed premium does not gate settings. |
| `GET /api/user/entitlement` | No API route. Firestore owner-read/server-write rules tested in `tests/firestore.rules.test.mjs` | Worker test covers signed-in read and verifies the response comes from that account; entitlement-dependent routes cover active/lapsed premium | None | No VPS endpoint, so no shared read case. |
| Cloud cycles: create | `server/cloud-cycles.test.js` | Worker tests cover create/update, malformed payloads, account scoping, and premium lapse | Contract test (`cycle premium, validation, save`) | Separate backends for most cases. |
| Cloud cycles: list/load | Firestore rules tests cover access; no VPS HTTP list/load route | Worker tests cover list/load and another-account records remain hidden, including while premium is lapsed | Contract test `lapsed premium` (Worker only, VPS has no route) | VPS direct Firestore behavior is not exercised with Worker route cases. |
| Cloud cycles: rename/delete | Firestore rules tests cover owner/write rules | Worker tests cover rename/delete, another-account records, and lapsed-premium policy (rename blocked, delete allowed) | Contract test `lapsed premium` (Worker only) | Separate backend tests. |
| Cloud cycle size limit | `server/cloud-cycles.test.js` and `server/cloud-cycle-payload.test.js` | Worker tests exercise payload validation and body limits | Contract test `payload boundary` (750000 bytes accepted, 750001 refused) | None for the boundary. |
| Custom products | Firestore rules tests cover hosted rules; no VPS HTTP API | Worker tests cover CRUD, premium lapse (writes blocked, read/delete allowed), validation, and cap | `cloudflare/custom-product-cap.test.mjs` checks Worker and Firestore caps (source check) | No shared CRUD cases; no VPS endpoint. |
| Workflow awareness | Firestore rules tests cover owner rules | Worker tests cover CRUD, document validation, and that list results exclude another account's records | Contract test (`Worker account records`), Worker only | No VPS endpoint or common behavioral cases. |
| `GET /api/admin/metrics` | `server/metricsRoutes.test.js` | Worker tests cover allowlist authorization, validation, and aggregation | Contract test (403 for non-admin, shape for admin) | Paired HTTP execution is in the contract test, not the parity source harness. |

## Route audit against stable/2.x (2026-12-27)

Outcome key: **same** means the same status and client-visible behaviour for the cases checked. **different-on-purpose** means a documented decision or a flag-gated feature. **gap** means a user-reachable difference that needs an owner decision or a fix. Gap issues are listed under [Gaps](#gaps).

Stable paths are under `server/` at `origin/stable/2.x`. Worker paths are under `cloudflare/` on `origin/main`. Firestore rules are `firestore.rules`.

| Route | Stable/2.x (production) | v3 Worker | Outcome | Evidence |
|---|---|---|---|---|
| `GET /api/health` | `analytics-app.js:53`, `{ ok: true }`, 60 s public cache | `PUBLIC_API_ROUTES` (`beta-clerk-d1-worker.mjs:1741`), plus a D1 probe that returns 503 on failure | same on the healthy path; different-on-purpose on D1 failure | parity test `health answers 200...`, `the Worker health route reports a D1 failure...` |
| `POST /api/sentry-tunnel` | `sentry-tunnel.js:160-163`, 100 kb raw body, 120 per minute | `PUBLIC_API_ROUTES` (`:1747`), `beta-worker-observability.mjs` | same | parity tests for DSN parsing, envelope routing, 100 kb cap, 5 s timeout, 120 per minute |
| `GET /api/billing/config` | `billingRoutes.js:16`, `billing-config.js:80-150` (annual promo from `STRIPE_PRICE_ANNUAL_PROMO` and window) | `getBillingConfig` (`:1751-1756`) hard-codes `annualPromoActive: false`; `premiumTrialEnabled` only when the flag is on | gap (promo, [#2538](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/2538)); premium trial different-on-purpose | contract `billing config, sessions...` (passes both sides for the fixture); `server/flags.json:4` (`premiumTrial`, dev, default false) |
| `POST /api/billing/checkout` | `billingRoutes.js:23-27`, 8 kb body, 401 when anonymous | handler `:172`; annual plan priced from `STRIPE_PRICE_ANNUAL_STANDARD` only (`:204`) | gap for the promo price ([#2538](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/2538)); otherwise same | contract `anonymous billing/checkout`, `billing/checkout` 400 and 200 |
| `POST /api/billing/portal` | `billingRoutes.js:33-37`, 8 kb body | `:173` | same | contract `billing/portal` 400 and 200 |
| `POST /api/billing/webhook` | `billingRoutes.js:17-21`, raw body, signature check | `PUBLIC_API_ROUTES` (`:1748`), `handleStripeWebhook` | same status and signature contract; freeze text differs (D-7) | contract `billing config, sessions and webhook signature` |
| `GET /api/capabilities/status` | `capabilities.js:19` | `PUBLIC_API_ROUTES` (`:1746`) | same | contract `public routes`: TSTM unavailable on both |
| `GET /api/tstm/latest`, `GET /api/tstm/status` | `tstm.js:228-237`, capability gate and read limiter | `TSTM_ROUTES` (`:1708`), `handleTstmRequest` | same while the capability is off (404 on both); enabling Auto-TSTM is a cutover runbook step | contract `public routes` (404 both) |
| `POST /api/metrics/event` | `metricsRoutes.js:60`, 2 kb body, 120 per minute | `recordProductMetric` (`:566`), `BODY_LIMITS.metricsEvent` (`beta-worker-utils.mjs:11`) | same status codes (401, 400, 413, 204); stable's 413 body is Express HTML, Worker's is JSON (D-4) | contract `metrics validation, event write and admin denial`, `anonymous metrics/event` |
| `GET /api/admin/metrics` | `metricsRoutes.js:62`, `ADMIN_UID_ALLOWLIST` | `readAdminMetrics` (`:394`), `ADMIN_CLERK_ID_ALLOWLIST` | same for 401 and 403; shape checked for admin. Operator step: `ADMIN_CLERK_ID_ALLOWLIST` was not set as of the cutover runbook (step 8) | contract `anonymous admin/metrics`, `metrics validation...` |
| `POST /api/cloud-cycles` (save) | `cloud-cycles.js:10` total cap 100; `:45-52` counts all of the user's cycles; `:66` premium check before validation; `:68` validates `payloadJson` only as a string under 750000 bytes (no JSON parse); `:75-79` 409 messages | `saveCloudCycle` (`:702-712`), `parseCloudCycleInput` (`:645-660`, JSON parse), `requirePremiumCloudStorage` (`:681-684`), quota per workspace (`cloud-cycle-quota.js:14-20`) | gap for the cap ([#2536](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/2536)); minor differences D-1 to D-3 | repro in #2536, run on the stable server code; contract `the hundredth severe cycle...` (severe only, so it cannot show the difference) |
| `GET /api/cloud-cycles`, `GET`/`PATCH`/`DELETE /api/cloud-cycles/:id` | No HTTP route on the VPS. The client reads and writes Firestore directly (`src/lib/cloudCyclesService.ts`). Rules: `firestore.rules:439-461` allow read and delete for owners, and create and update (including rename) only with premium | `listCloudCycles` (`:590`), `readCloudCycle` (`:715`), `updateCloudCycleLabel` (`:722`, premium at `:742`), delete (`:747-748`) | same lapsed-premium policy (read and delete open, rename and create blocked); different transport on purpose. Migrated-row quota gap is [#2537](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/2537) | new contract subtest `lapsed premium: Worker keeps reads and deletes and refuses rename` (passes on main; passes on stable mix) |
| Cloud cycle size limit | `cloud-cycles.js:11` 750000 bytes; `express.json` 800 kb (`:88`) | `MAX_CYCLE_BYTES` 750000 (`beta-worker-utils.mjs:6`), `BODY_LIMITS.cloudCycleSave` 800 kb (`:12`), schema CHECK at `cloudflare/migrations/0001_beta_auth_data.sql:42` | same | new contract subtest `payload boundary` (exact 750000 saves, 750001 refused; passes on both) |
| Legacy inline cycles (`userSettings.cloudCycles`) | Read by the client as a fallback (`src/lib/cloudCyclesService.ts`, `readLegacyStore`). Firestore snapshot exporter folds them into the cycle list (`server/export-firestore-beta-snapshot.mjs:88-96`, `:133-136`) | Migration strips them from settings (`cloudflare/beta-user-migration.mjs:19-29`) and imports the folded cycles (`:166-175`) | same for migrated data; relies on the exporter | exporter tests in `server/export-firestore-beta-snapshot.test.mjs` |
| `GET /api/user/settings`, `PUT /api/user/settings` | No HTTP route. Rules: `firestore.rules:394-401` (read and write for owner), validation `:217-229` | `GET`/`PUT` (`:390-391`), `saveUserSettings` (`:549-566`), key list `CLIENT_SETTINGS_KEYS` (`:405-409`), ported validation | same validation rules, different transport; no both-backend test | Worker tests; no shared case |
| `GET /api/user/entitlement` | No HTTP route. Client reads `userEntitlements` in Firestore | `:392`; beta override resolved at `beta-clerk-d1-worker.mjs:62-68` and `:1175-1179` | same beta-override semantics (`server/billing.js:105-114`) | Worker tests; no shared case |
| `GET /api/user/metrics` | No HTTP route (Firestore `userMetrics`) | `:393` | not compared beyond the route | none |
| `GET`/`PUT`/`DELETE` workflow awareness, `GET`/`POST`/`PATCH`/`DELETE` custom products | No VPS route. Firestore subcollections | `:870-875`, `:1045-1046` and onward | not comparable on the VPS; Worker-only | Worker tests, contract `Worker account records` |
| `GET`/`PUT` user records (forecast, discussion, verification) | No route on either side in the client | dispatch in `handleUserRecordRoutes` | open question in #1910; not a client path | none |
| `POST /api/account/delete` | `account-lifecycle.js:356-359`: reauthentication, `DELETE` confirmation, Firebase and Firestore cleanup. Client calls it from `src/auth/firebaseAuthBackend.ts:71` | No route (404). Clerk `user.deleted` webhook runs `deleteBetaUserData` (`beta-clerk-d1-worker.mjs:1896-1921`) | different-on-purpose (`docs/operations/v3-cutover-decisions.md`). Webhook configuration is UNVERIFIED (cutover runbook step 5) | contract `only Express exposes account deletion`; the Clerk dashboard was not checked |
| `POST /api/webhooks/clerk`, `POST /api/internal/tstm-status-sync` | not on the VPS | `:2156-2157` | Worker-only | Worker tests |
| Unknown `/api/*` | `analytics-app.js:67` returns 404 with an empty body, for any caller | Signed in: `handleAuthenticatedApi` returns JSON 404 (`:168`). Anonymous: `handleApi` returns 401 (`:1776`) before the router runs. Non-API paths go to the static guard at `:2166` | Signed-in requests: same status; body differs (D-5). Anonymous requests: different status, 404 on stable and 401 on the Worker (D-5) | `legacyCutover.ts` checks status only |
| Anonymous request to a protected route | 401 `Authentication required.` (`cloud-cycles.js:63`) | 401 `A verified Clerk session is required.` (`beta-clerk-d1-worker.mjs:1776`) | same status; message differs (D-6) | contract `anonymous ...` (401 on both) |
| Write freeze | 503 `code: 'write_freeze'` (`server/write-freeze.js:43`) | 503 `code: 'write_freeze'` (`cloudflare/write-freeze.mjs:24-29`) | same status and code, which is what the v2.7 prompt checks (`src/lib/legacyCutover.ts`). Webhook text differs (D-7) | `legacyCutover.test.ts` on stable; Worker freeze tests |
| `GET /api/me/bootstrap` | No route on stable (unknown path, so the empty 404 at `analytics-app.js:67`). No stable `src/` caller | Signed in: `bootstrapAccount` returns the account, migration status and beta flag (`beta-clerk-d1-worker.mjs:171`, `:185`). Anonymous: 401 (`:1776`) | Worker-only. Not a gap: the v2 client never sends it. The v3 caller is `src/auth/ClerkAuthContextProvider.tsx:370` on `main` | Worker tests in `cloudflare/beta-clerk-d1-worker.test.mjs` call it throughout; no shared case |
| `POST /api/beta/claim` | No route on stable. `App.tsx:173` says the closed-beta gate is gone, so there is no invite check to match | Signed in: `claimBetaAccess` (`beta-clerk-d1-worker.mjs:373`) checks the invite (`:366`, 403 `Invalid invite.`) and caps the body. Anonymous: 401 (`:1776`) | Worker-only, v3 beta mechanism. Not a production difference. Whether invites carry into the cutover is not decided here | Worker tests in `cloudflare/beta-clerk-d1-worker.test.mjs`; no shared case |
| `POST /api/desktop/sign-in-ticket` | No route on stable, and no stable client code for desktop sign-in | Signed in: `createDesktopSignInTicket` (`cloudflare/beta-desktop-sign-in.mjs:14`), routed at `beta-clerk-d1-worker.mjs:179`. Anonymous: 401 (`:1776`) | Worker-only. The caller is `src/components/Beta/DesktopSignInPage.tsx:35` on `main` | Worker and `DesktopSignInPage.test.tsx:78` check the request shape; no shared case |
| `GET /api/app-health` | No route on stable (empty 404). Only `/api/health` exists there (`analytics-app.js:53`) | Public, no session needed (`beta-clerk-d1-worker.mjs:1742`). `handleAppHealthCheck` (`beta-worker-observability.mjs:45`) checks the app shell and its bundles | Worker-only monitor route. `docs/agents/release-ops.md:19` names `app.gfcweather.com/api/app-health` as a production check. Stable answers that path with an empty 404, so that check would fail if it pointed at stable. The live host was not checked | Worker tests at `cloudflare/beta-clerk-d1-worker.test.mjs:104` and `:108`; no shared case |
| `GET /api/tstm/health` | No route on stable. `tstm.js:228-237` registers only `latest` and `status`, so the path gets the empty 404 | Public, and it skips the Auto-TSTM capability gate on purpose (`beta-clerk-d1-worker.mjs:1744`). `tstm-worker.mjs` answers 503 `{ ok: false, failing: ['tstm.storage'] }` when the bucket is unbound (`:185`), otherwise `handleHealth` (`:190`) | Worker-only monitor route. Auto-TSTM is off on both backends, so there is no user path. `docs/agents/release-ops.md:24` names it as a production check | Worker test `cloudflare/beta-clerk-d1-worker.test.mjs:178`; no shared case |

## Gaps

Each gap has a GitHub issue under milestone v3 and [#1910](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/1910). None is fixed in this change.

| # | Severity | Gap | Reproduction | Issue |
|---|---|---|---|---|
| G-1 | Medium | Stable caps an account at 100 cycles across all workspaces. The Worker (and `main`'s `server/cloud-cycles.js`) caps each workspace at 100, so one account can hold up to 500. There is no decision record for the change. | Seed 50 `severe` and 50 `mesoscale` cycles. A 101st `severe` save gets 409 on stable and 200 on the Worker. The stable side was run against the stable server code (see [Harness limits](#harness-limits)). | [#2536](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/2536) |
| G-2 | Medium | Migrated cycles are imported with `migration_import = 1` and are not counted in the new-write quota (`beta-clerk-d1-worker.mjs:621`). `docs/research/beta-clerk-auth-migration.md:65` says creates stay blocked above the cap. The rehearsal asserts the opposite (`rehearse.mjs:684`). | Import an account with 150 `severe` cycles, then save one more. The Worker returns 200. | [#2537](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/2537) |
| G-3 | Low now, high if a promo runs on v3 | The Worker never reports or charges the annual promo that stable honours (`billing-config.js:80-111`). The promo variables are blank in the VPS deploy env (`deploy-main-to-vps.yml:573-574`). | Set `STRIPE_PRICE_ANNUAL_PROMO` and an open window on stable: `annualPromoActive` is `true`. The Worker reports `false` and checkout uses the standard price. | [#2538](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/2538) |

## Differences with no user path (no issue)

These differ between stable and the Worker, but no current client path reaches them. They are listed so the decision is visible. Each is a candidate for an owner decision if the cutover needs it.

- **D-1. Non-JSON `payloadJson`.** Stable stores any string under 750000 bytes (`cloud-cycles.js:23`, returns 200 in the contract run). The Worker requires JSON (`beta-clerk-d1-worker.mjs:645-660`, 400). The client always calls `JSON.stringify` on the payload.
- **D-2. Lapsed premium with an invalid body.** Stable checks premium before validation (`cloud-cycles.js:66-68`, 403). The Worker validates first (`saveCloudCycle` at `:702-710`, 400). A valid client never sends an invalid body.
- **D-3. Cross-account cycle id.** Stable returns 409 `Cloud cycle belongs to another account.` (`cloud-cycles.js:79`). The Worker's primary key is `(user_id, id)` (`cloudflare/migrations/0001_beta_auth_data.sql:34-46`), so the same id creates a separate row for another account. Client cycle ids are random UUIDs.
- **D-4. 413 body format.** Stable's Express returns an HTML page for oversized metrics bodies (the contract run failed to parse it). The Worker returns JSON. Status is the same. The client's handling of the 413 body was not checked.
- **D-5. Unknown route body and, for anonymous requests, status.** Stable returns an empty 404 for any unknown `/api/*` path (`analytics-app.js:67`). For a signed-in request the Worker returns a JSON 404 (`:168`), so only the body differs. For an anonymous request the Worker returns 401 first (`beta-clerk-d1-worker.mjs:1776`), so the status differs too. The client matches status only.
- **D-6. 401 message.** Stable: `Authentication required.`. Worker: `A verified Clerk session is required.`. The v3 client does not match on either message. The v2 client shows its own fallback text (`cloudCyclesService.ts:490`).
- **D-7. Webhook write-freeze text.** Same status and code. Only the message differs (`server/write-freeze.js:27-30`).
- **D-8. Premium trial.** Main-only. `server/flags.json:4` sets `premiumTrial` to dev with default false, so production does not change. The billing config adds `premiumTrialEnabled` only when the flag is on.
- **D-9. Account deletion.** Clerk owns it, by decision (`docs/operations/v3-cutover-decisions.md`). See the route table.

## Harness limits

- **The in-repo contract compares the Worker with `main`'s `server/`, not with production.** `cloudflare/production-api-contract.test.mjs` loads `../server/analytics-app.js` from the checkout. On `main` that server already uses the per-workspace quota (`server/cloud-cycles.js:11`, `:44`) and the premium-trial billing config. So a passing contract test does not show parity with production.
- **Stable runs were done outside the repo.** To run the same contract against stable's server, the Worker's `../server/` imports were pointed at a copy of `main`'s server modules, and the stable `server/` was loaded for the Express app. The harness fake Firestore needed `where().limit()` and `size` to run stable's quota branch. Those changes were made in a scratch copy and are not committed. Results from that run: all subtests pass on stable except the HTML 413 parse (D-4) and the non-JSON payload (D-1). The new boundary and lapsed-premium subtests pass on both sides. The quota repro (G-1) behaves as described.
- **The fake D1 does not run the quota SQL.** The Worker side of G-1 and G-2 comes from reading `beta-clerk-d1-worker.mjs:614-621`, not from a D1 run. The migration rehearsal (`cloudflare/migration-rehearsal/`) is the place to check it against real SQL.
- **Firestore rules are not run against the Worker.** The rule-based expectations come from reading `firestore.rules`. The emulator suite (`tests/firestore.rules.test.mjs`) is not run in this change.

## #1910 acceptance points

| Acceptance point (#1910) | Status | Why |
|---|---|---|
| Parity table with each route tested on both backends | **Not met** | Cloud cycle list, load, rename and delete, settings, entitlement, workflow awareness and custom products have no HTTP route on stable. Their stable behaviour is Firestore rules, which need the emulator. No case runs the same request against both. |
| Firestore rules replaced with explicit Worker authorization and a test per rule case | **Partly met** | The lapsed-premium policy matches the rules. Per-rule coverage is in Worker unit tests. Not every rule case has a mapped test (for example, the `payload` subcollection rules and the `userSettings` create rule that forbids `cloudCycles`). |
| Contract tests that run against both backends | **Partly met** | The contract runs both sides, but its VPS is `main`'s server. Production (`stable/2.x`) was checked outside the repo only. |
| Quotas (750 KB limit, per-user cap, 30 saves per minute) | **Not met** | The cap differs (G-1), and migrated rows are excluded (G-2). The 750 KB limit and the 30 per minute save limit match. |
| Forecast, discussion and verification decision | **Not met** | No decision recorded. See Open questions. |
| Account deletion | **Not verified** | The Clerk webhook configuration is UNVERIFIED (cutover runbook step 5). No Clerk dashboard access was used. |
| Signed-in beta walkthrough | **Not done** | No test account or beta copy was used. See the walkthrough section below. |

## Other routes checked

`production-api-parity.test.mjs` runs same-case comparisons for Sentry DSN parsing and envelope routing, and exercises Worker health responses while pinning the VPS health contract. It also checks CORS absence, route inventories, and configured rate limits. The Worker and VPS route inventories include billing, capabilities, metrics, TSTM, account deletion, and Worker-only routes; inventory is not behavioral parity coverage. See the test for exact route lists and assertions.

## Open questions

- **Forecast, discussion, and verification endpoints.** The Worker dispatches `/api/user-records/:type` CRUD for `forecasts`, `discussions`, and `verifications`. D1 migration `0001_beta_auth_data.sql` labels `user_records` future opt-in. There is no corresponding VPS route in `configureApp` or Firestore snapshot rules. This document does not decide whether these endpoints should become active.
- **Annual promo flag.** VPS billing config derives `annualPromoActive` from billing configuration. The Worker returns it as hard-coded `false` (G-3, [#2538](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/2538)).
- **Metric dedupe counts.** Firestore has server-only `adminMetricDedupes`. D1 records `product_metric_events` and enforces a daily quota trigger. The repo tests do not establish that the resulting counts match. No parity decision is recorded here.

## Limits of this check

No signed-in beta walkthrough was run. No live service, account, or user data was accessed. The tests here are local source and unit tests only; they do not establish production behavior.

## Beta test-copy walkthrough still needed

- Sign in with a test account on the beta test copy. Confirm settings and entitlement reads show that account's values.
- With a premium test account, create a cloud cycle and custom product, then list, load, rename, and delete the cycle. Exercise custom product update and delete.
- With a second test account, confirm the first account's cycle, settings, entitlement, workflow-awareness records, and custom products do not appear or load.
- Let premium lapse on the first account. Confirm cloud cycle and custom product reads/deletes still work while writes and cycle rename are denied.
- Sign in as an allowlisted admin and a non-allowlisted account. Confirm `GET /api/admin/metrics` succeeds only for the admin.
- Record the beta test-copy URL/build and outcomes in the issue or PR. Do not use a live production account.
