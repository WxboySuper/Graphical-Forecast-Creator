# v3 API parity

Checked against the current working tree on 2026-12-26. The route inventory comes from the `configureApp` registrars in `server/analytics-app.js` and the dispatch table in `cloudflare/beta-clerk-d1-worker.mjs`. "Both-backend test" means a test in `cloudflare/production-api-parity.test.mjs` runs a shared case against both implementations. A route registration or source pin is listed as such, not counted as behavioral parity coverage.

| Route or contract | VPS test | Worker test | Both-backend test | Gap |
|---|---|---|---|---|
| `GET /api/user/settings`, `PUT /api/user/settings` | No API route. Firestore client rules, tested in `tests/firestore.rules.test.mjs` | Worker tests cover settings read/write, validation, sign-in requirement, and account isolation | None | No VPS route or shared route cases. Lapsed premium does not gate settings. |
| `GET /api/user/entitlement` | No API route. Firestore owner-read/server-write rules tested in `tests/firestore.rules.test.mjs` | Worker test covers signed-in read and verifies the response comes from that account; entitlement-dependent routes cover active/lapsed premium | None | No VPS endpoint, so no shared read case. |
| Cloud cycles: create | `server/cloud-cycles.test.js` | Worker tests cover create/update, malformed payloads, account scoping, and premium lapse | None | Separate backends. No shared authenticated persistence harness. |
| Cloud cycles: list/load | Firestore rules tests cover access; no VPS HTTP list/load route | Worker tests cover list/load and another-account records remain hidden, including while premium is lapsed | None | VPS direct Firestore behavior is not exercised with Worker route cases. |
| Cloud cycles: rename/delete | Firestore rules tests cover owner/write rules | Worker tests cover rename/delete, another-account records, and lapsed-premium policy (rename blocked, delete allowed) | None | Separate backend tests. |
| Cloud cycle size limit | `server/cloud-cycles.test.js` and `server/cloud-cycle-payload.test.js` | Worker tests exercise payload validation and body limits | None. `cloudflare/beta-worker-body-limits.test.mjs` is a separate source/unit check | No shared size boundary case. The parity file has no paired route harness. |
| Custom products | Firestore rules tests cover hosted rules; no VPS HTTP API | Worker tests cover CRUD, premium lapse (writes blocked, read/delete allowed), validation, and cap | `cloudflare/custom-product-cap.test.mjs` checks Worker and Firestore caps (source check) | No shared CRUD cases; no VPS endpoint. |
| Workflow awareness | Firestore rules tests cover owner rules | Worker tests cover CRUD, document validation, and that list results exclude another account's records | None | No VPS endpoint or common behavioral cases. |
| `GET /api/admin/metrics` | `server/metricsRoutes.test.js` | Worker tests cover allowlist authorization, validation, and aggregation | Existing parity file inventories route and rate limit only | No shared authorized/unauthorized response cases. Paired HTTP execution is not practical in the source-only parity harness. |

## Other routes checked

`production-api-parity.test.mjs` runs same-case comparisons for Sentry DSN parsing and envelope routing, and exercises Worker health responses while pinning the VPS health contract. It also checks CORS absence, route inventories, and configured rate limits. The Worker and VPS route inventories include billing, capabilities, metrics, TSTM, account deletion, and Worker-only routes; inventory is not behavioral parity coverage. See the test for exact route lists and assertions.

## Open questions

- **Forecast, discussion, and verification endpoints.** The Worker dispatches `/api/user-records/:type` CRUD for `forecasts`, `discussions`, and `verifications`. D1 migration `0001_beta_auth_data.sql` labels `user_records` future opt-in. There is no corresponding VPS route in `configureApp` or Firestore snapshot rules. This document does not decide whether these endpoints should become active.
- **Annual promo flag.** VPS billing config derives `annualPromoActive` from billing configuration. The Worker currently returns it as hard-coded `false`. No parity decision is recorded here.
- **Metric dedupe counts.** Firestore has server-only `adminMetricDedupes`. D1 records `product_metric_events` and enforces a daily quota trigger. The repo tests do not establish that the resulting counts match. No parity decision is recorded here.

## Limits of this check

No signed-in beta walkthrough was run. No live service, account, or user data was accessed. The tests here are local source/unit tests only; they do not establish production behavior.

## Beta test-copy walkthrough still needed

- Sign in with a test account on the beta test copy. Confirm settings and entitlement reads show that account's values.
- With a premium test account, create a cloud cycle and custom product, then list, load, rename, and delete the cycle. Exercise custom product update and delete.
- With a second test account, confirm the first account's cycle, settings, entitlement, workflow-awareness records, and custom products do not appear or load.
- Let premium lapse on the first account. Confirm cloud cycle and custom product reads/deletes still work while writes and cycle rename are denied.
- Sign in as an allowlisted admin and a non-allowlisted account. Confirm `GET /api/admin/metrics` succeeds only for the admin.
- Record the beta test-copy URL/build and outcomes in the issue or PR. Do not use a live production account.
