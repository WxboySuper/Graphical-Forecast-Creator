# v3 API parity

Checked against the current working tree on 2026-12-25. The route inventory comes from the `configureApp` registrars in `server/analytics-app.js` and the dispatch table in `cloudflare/beta-clerk-d1-worker.mjs`. "Both-backend test" means a test in `cloudflare/production-api-parity.test.mjs` runs a shared case against both implementations. A route registration or source pin is listed as such, not counted as behavioral parity coverage.

| Route or contract | VPS test | Worker test | Both-backend test | Gap |
|---|---|---|---|---|
| `GET /api/user/settings`, `PUT /api/user/settings` | No API route. Settings are Firestore client rules, covered by `tests/firestore.rules.test.mjs` | `cloudflare/beta-clerk-d1-worker.test.mjs` | None | No common route or shared cases; settings behavior differs in storage/API shape |
| `GET /api/user/entitlement` | No API route. Firestore owner-read/server-write rules covered by rules tests | Worker tests cover entitlement-dependent behavior; direct read coverage not confirmed | None | No VPS endpoint; read contract not compared |
| Cloud cycles: create | `server/cloud-cycles.test.js` | Worker tests in `cloudflare/beta-clerk-d1-worker.test.mjs` | Existing parity file pins the route and related limits, but does not run save cases on both | Independent tests; common authenticated persistence harness absent |
| Cloud cycles: list/load | Firestore rules tests cover access; no VPS HTTP list/load route | Worker tests cover GET collection and ID routes | None | VPS direct Firestore behavior is not exercised with the Worker cases |
| Cloud cycles: rename/delete | Firestore rules tests cover owner/write rules | Worker tests cover PATCH/DELETE | None | Separate backend tests; parity of response and lapsed-premium cases not established |
| Cloud cycle size limit | `server/cloud-cycles.test.js` and `server/cloud-cycle-payload.test.js` | Worker tests exercise Worker body/payload validation | None. `cloudflare/beta-worker-body-limits.test.mjs` is a separate source/unit check | No shared size boundary case run against both implementations |
| Custom products | Firestore rules tests cover hosted rules; no VPS HTTP API | Worker tests cover CRUD | `cloudflare/custom-product-cap.test.mjs` checks the Worker and Firestore caps match (source check) | No shared CRUD cases; cap equality is source-checked only |
| Workflow awareness | Firestore rules tests cover owner rules | Worker tests cover CRUD and document validation | None | No common behavioral cases |
| `GET /api/admin/metrics` | `server/metricsRoutes.test.js` | Worker tests cover admin allowlist and reads | Existing parity file inventories route and rate limit only | No shared authorized/unauthorized response cases |

## Other routes checked

`production-api-parity.test.mjs` runs same-case comparisons for Sentry DSN parsing and envelope routing, and exercises Worker health responses while pinning the VPS health contract. It also checks CORS absence, route inventories, and configured rate limits. The Worker and VPS route inventories include billing, capabilities, metrics, TSTM, account deletion, and Worker-only routes; inventory is not behavioral parity coverage. See the test for exact route lists and assertions.

## Open questions

- **Forecast, discussion, and verification endpoints.** The Worker dispatches `/api/user-records/:type` CRUD for `forecasts`, `discussions`, and `verifications`. D1 migration `0001_beta_auth_data.sql` labels `user_records` future opt-in. There is no corresponding VPS route in `configureApp` or Firestore snapshot rules. This document does not decide whether these endpoints should become active.
- **Annual promo flag.** VPS billing config derives `annualPromoActive` from billing configuration. The Worker currently returns it as hard-coded `false`. No parity decision is recorded here.
- **Metric dedupe counts.** Firestore has server-only `adminMetricDedupes`. D1 records `product_metric_events` and enforces a daily quota trigger. The repo tests do not establish that the resulting counts match. No parity decision is recorded here.

## Limits of this check

No signed-in beta walkthrough was run. No live service, account, or user data was accessed. The tests here are local source/unit tests only; they do not establish production behavior.
