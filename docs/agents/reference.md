# Lookup tables

## VPS and Clerk+D1 API parity

The Clerk+D1 Worker is not covered by one shared contract suite for every API route. Route inventory assertions live in `cloudflare/production-api-parity.test.mjs`; handlers have separate backend tests. Shared route-level parity currently covers health and Sentry tunnel behavior. The test files below provide backend-specific coverage for the other shared routes.

| Route group | VPS coverage | Worker coverage | Remaining parity gap |
|---|---|---|---|
| Health, Sentry tunnel, capability status, TSTM reads | `server/analytics-app.test.js`, `server/sentry-tunnel.test.js`, `server/feature-capabilities.test.js`, `server/tstm.test.js` | `cloudflare/production-api-parity.test.mjs`, `cloudflare/tstm-worker.test.mjs` | Not all route behavior is compared across backends in one contract suite. |
| Billing config, webhook, checkout, portal | `server/billingRoutes.test.js`, `server/billing-webhook.test.js`, `server/billing-config.test.js` | `cloudflare/beta-clerk-d1-worker.test.mjs` | Annual promo is hard-coded off in Worker; config-dependent parity is unresolved. |
| Cloud cycles | `server/cloud-cycles.test.js`, `server/cloud-cycle-payload.test.js` | `cloudflare/beta-clerk-d1-worker.test.mjs`, `cloudflare/custom-product-cap.test.mjs` | VPS route contract tests only create; Worker has list/load/update/delete. Field-level parity is tracked separately. |
| Metrics and admin metrics | `server/metricsRoutes.test.js`, `server/metrics.test.js` | `cloudflare/beta-clerk-d1-worker.test.mjs` | Dedupe/counting equivalence is not verified. |
| Account deletion | `server/account-lifecycle.test.js` | Clerk deletion webhook coverage in `cloudflare/beta-clerk-d1-worker.test.mjs` | Different entry points by design; signed-in production-style walkthrough is not recorded. |
| Worker-only settings, entitlement, workflow awareness, custom products, user records and invite claim | No VPS counterpart | `cloudflare/beta-clerk-d1-worker.test.mjs`; signed-in testmode spec under `e2e/testmode/` | Firestore or user-record parity is not established for every route. Invite claim requires a real invite flow and credentials. |

The testmode browser specs skip when their external test-copy credentials and URL are absent. They do not prove beta behavior when skipped. See `scripts/v3-testmode/README.md` for required inputs and side effects.

Facts verified against the code on 2026-11-26 (v3 beta 6). Re-verify with grep before relying on a value; the code wins.

## Routes (`src/App.tsx`)

| Path | Page | Notes |
|------|------|-------|
| `/` | `HomePage` | `*` redirects to `/`; retired `/beta` and `/beta-access/*` links also redirect to `/` |
| `/forecast`, `/forecast/<workspace>` | forecast workspace pages | Workspaces from `src/config/forecastWorkspaces.ts`; legacy routes redirect through `src/routing/forecastWorkspaceRoutes.ts`. Contract: [workspace boundaries](../architecture/forecast-workspace-boundaries.md) |
| `/discussion/*` | redirect | Legacy paths go to Severe with `surface=discussion` by default; a workspace hint can select another workspace |
| `/verification`, `/monitor` | lazy pages | `Suspense` + `RouteFallback` |
| `/account`, `/cloud`, `/admin` | account (including checkout), cloud library, admin metrics | none |
| `/pricing`, `/updates` | redirect to the marketing site (`gfcweather.com/pricing/`, `/updates/`) through `ExternalRedirect`; the pages live in `marketing/src` | the VPS nginx exact-match rule for `/updates` only matters for the legacy VPS frontend |
| gated | built by `src/routing/buildFeatureGatedRoutes.tsx` | e.g. `/tropical`, `/collaborate`; absent when disabled |

## Redux slices (`src/store`)

`appModeSlice`, `forecastSlice` (+ `forecastSliceSelectors`, `forecastSliceWorkspaceHelpers`, custom layer/category/feature reducers, cycle hydration/copy/completion/blank-cycle helpers), `verificationSlice`, `monitorSlice`, `stormReportsSlice`, `overlaysSlice`, `themeSlice`, `mesoscaleSlice`, `winterSlice`. Rules: [deterministic transitions](../architecture/deterministic-redux-transitions.md); reducers pure; Immer configured in `src/immerSetup.ts`.

## Core types (`src/types/outlooks.ts`)

`OutlookType = tornado|wind|hail|categorical|totalSevere|day4-8`; `DayType = 1..8`; `DiscussionMode = diy|guided`. Shapes: `OutlookData`, `OutlookDay`, `ForecastCycle`, `GFCForecastSaveData` (the exported JSON), `DiscussionData`. Persisted/imported data must pass strict validation (custom layers: `src/lib/customProducts.ts`).

## Server API (`server/`)

| Route | Auth | Source |
|-------|------|--------|
| `GET /api/capabilities/status` | none | capability status (exact shape locked by tests) |
| `GET /api/billing/config` | none | public billing config |
| `POST /api/billing/checkout`, `/portal` | Firebase ID token | `billingRoutes.js` |
| `POST /api/billing/webhook` | Stripe signature | `billing-webhook-state.js` |
| `POST /api/cloud-cycles` | Firebase token + entitlement | `cloud-cycles.js` |
| `POST /api/account/delete` | Firebase token | `account-lifecycle.js` |
| `POST /api/metrics/event` | device/account | `metricsRoutes.js` |
| `GET /api/admin/metrics` | `ADMIN_UID_ALLOWLIST` | `metricsAdminReads.js` |
| `POST /api/sentry-tunnel` | none (validates DSN) | `sentry-tunnel.js` |
| `GET /api/tstm/latest`, `/status` | none, capability-gated | `tstm.js` |

Python Auto-TSTM generator: `server/weather/` (tests: `python -m unittest discover -s server/weather -p 'test_*.py'`, deps `server/requirements.txt`).

## Firestore (`firestore.rules`, hostile-client tested)

`userProfiles/{uid}`, `userSettings/{uid}`, `userEntitlements/{uid}` (server-written), `serverFeatureCapabilities/{id}`, `userMetrics/{uid}`, `users/{uid}/workflowAwareness/{cycleId}`, `users/{uid}/customProducts/{slot}` (20 fixed slots `product-01..20`), `cloudCycles/{id}` + `/payload/payload`, `adminDailyMetrics`, `adminMetricDedupes`; everything else denied. Deploy/verify: [rules deployment](../operations/firestore-rules-deployment.md).

## Limits seen in code

per-workspace cloud-cycle caps (`CLOUD_CYCLE_QUOTA_BY_WORKSPACE` in `server/cloud-cycle-quota.js`, 100 each; a missing `workspaceId` counts as Severe), `MAX_PAYLOAD_BYTES = 750000` per cloud cycle, `MAX_DAILY_DEVICES_PER_ACCOUNT = 5`, custom products 20 slots, 1-12 categories per custom layer. CI's JS bundle budgets track eager route loads and the total raw bundle size; see [CI and gotchas](ci-and-gotchas.md#javascript-bundle-budgets).

## Browser storage keys

`forecastData` (+ `:user-<id>`, `:custom`, `:mesoscale`, `:winter` variants), `gfc-cycle-history` (+ user-scoped, `-claim`), `gfc-forecast-ledger-v1` (+ user-scoped), `gfc-forecast-grade-cards-v1:user:<id>`, `gfc-forecast-grade-snapshot-v1:user:<id>:<card>`, `gfc-active-forecast-workflow`, `gfc-monitor-settings`, `gfc-forecast-ui-variant`, `gfc-last-active-local-day`, `gfc-completion-handoff-handled`, `darkMode`, `gfcInstallationId`, `gfc-telemetry-consent`, `gfc-telemetry-active-day`, `gfc-privacy-policy-accepted`, `gfc-tos-accepted`, dev-only `gfc-local-beta-bypass`, `gfc-local-test-account`. Changing a key or its shape needs migration/compat handling and a note in the relevant doc.

Autosave snapshots in `forecastData` may carry an optional top-level `discussionDraftsByScope` map of unpublished discussion editor drafts for that workspace. `parseStoredDiscussionDrafts` (`src/utils/discussionDraftPersistence.ts`) drops malformed drafts on local restore; older snapshots without the field load unchanged.

Cycle-history migration imports the unscoped `gfc-cycle-history` value into an account scope only when that scope has no readable snapshot (including a valid empty snapshot) and the legacy claim allows it. Reloads never overwrite an existing account snapshot.

Local history retention: saved cycles keep the latest 50. The forecast ledger (`src/utils/forecastLedger.ts`) keeps one small record per workspace and forecast date after a cycle is evicted, and drops it when the user deletes that forecast. Grade cards keep about 13 months and never fewer than the latest 25. History from 2026 (the recap year) is not trimmed; the UI shows 25 and only those keep premium snapshots. The window lives in `src/utils/historyRetention.ts`.

Year in Forecasting reads the account-scoped ledger and grade cards through `src/features/yearInForecasting/data/`. `buildYearData` groups ledger records by local forecast calendar date, counts ledger day slots as forecast days, and uses recorded hail, wind, and tornado hazard-day entries for whole-percent shares. It computes monthly focus from the ledger's coarse hazard centres only; missing centres and months without forecasts stay `null`. Grade cards use their SPC report date when present, otherwise their local creation date. The hook filters the ledger with the shared retention window and returns no data while signed out. The report has a calendar-year view; its convective season constant covers April through July, when GFC's history is reliable and tornado, hail, and wind activity overlap. `useYearRecapData` reads the current calendar year through that hook in production and maps signed-out, empty, and ready states to the recap gates; development builds keep the dense and sparse fixtures and `?data=` selector behind `__GFC_DEV_MODE__`. Optional usage events count recap opens, last-scene reaches, guesses and skips, voice switches, and story/post card downloads with names only (see [workflow analytics](../workflow-analytics.md)).

Mesoscale areas (`forecastData:mesoscale`, JSON export/import) may carry an optional `style` (fill pattern, colors, strength, outline width and dash); `schemaVersion` stays 1 and an area without `style` is unchanged. Loading runs `sanitizeSavedAreaStyles` (`src/utils/mesoscaleAreaStyleValidation.ts`), which clamps or drops bad style fields instead of rejecting the save. Older builds reject a save that contains `style`, so a rollback of the `mesoscaleAreaStyling` flag must not precede a rollback of the code.

Winter saves (`forecastData:winter`, JSON export/import) use the envelope `{schemaVersion: 1, workspaceId: 'winter', forecast}` (`src/utils/winterPersistence.ts`), where `forecast` is a `WinterForecast` (`src/types/winter.ts`): user named windows, snow and ice layers with user defined categories and thresholds, drawn areas, timeline entries, an inline discussion, and an `amountUnit` user setting that amounts are written in. Loading runs `getWinterValidationError` (`src/utils/winterValidation.ts`), which checks each entry on its own and rejects unknown or malformed saves. It does not check windows against each other, category ranges against each other, or limits on how many entries a forecast holds, and it does not require links between entries to resolve. Cloud storage is not wired yet. The cloud payload contract is #1919. The shared severe autosave is disabled on the Winter route (`useAutoSave` enabled flag in `src/App.tsx`), because for signed-in users the shared key and the Winter key are the same slot and only `useWinterAutoSave` may write a Winter envelope there. The Winter editor's layers, categories, polygon areas, drawing undo/redo, unit setting, and probabilistic layer/area probability values read and write `winterSlice` and `useWinterAutoSave` saves that forecast in the envelope. Time windows, timeline, discussion, title, and editor selections stay in the legacy local draft (`gfc-winter-workspace-draft-v1`) until #1918; a legacy draft migrates into the slice when no envelope is stored, and a newer legacy draft replaces a stale envelope.

## Environment variables (names only)

Client (build-time, `VITE_*`): `VITE_BUILD_TARGET`, `VITE_FEEDBACK_API_URL`, `VITE_TELEMETRY_BASE_URL`, `VITE_MESOSCALE_WORKER_URL` or `VITE_MESOSCALE_WORKER_URL_{LOCAL,BETA,STAGING,PRODUCTION}`, `VITE_MESOSCALE_FIXTURES`, `VITE_MESOSCALE_DEMO` (local only), `VITE_FIREBASE_{API_KEY,AUTH_DOMAIN,PROJECT_ID,APP_ID}`, `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT`. Anything `VITE_*` ships to the browser: never put secrets there.

Server: `PORT`, `SERVER_TARGET`, `APP_BASE_URL` (`https://app.gfcweather.com` in production), `BETA_WORKER_SHARED_SECRET`, `PRODUCTION_WORKER_SHARED_SECRET`, `ADMIN_UID_ALLOWLIST`, `METRICS_HASH_SALT`, `FIREBASE_ADMIN_{PROJECT_ID,CLIENT_EMAIL,PRIVATE_KEY}`, `STRIPE_{SECRET_KEY,WEBHOOK_SECRET,PRICE_MONTHLY,PRICE_ANNUAL_STANDARD,PRICE_ANNUAL_PROMO,PROMO_START,PROMO_END}`, `SENTRY_{DSN,BROWSER_DSN,ENVIRONMENT,RELEASE,TRACES_SAMPLE_RATE}`, plus capability switches `TSTM_GENERATION_ENABLED`, `TSTM_INGESTION_ENABLED`, `EMERGENCY_DISABLED_CAPABILITIES`. Loaded by `server/load-env.js`; deploy env written by `scripts/write-deployment-env.mjs`. Browser API requests use the app Worker. Keep `https://app.gfcweather.com` and `https://gfcweather.com` in Worker CORS origin lists during the hostname transition.

## GitHub

- Labels in use: type (`Bug`, `Enhancement`, `Feature`, `Refactor`, `Documentation`, `Accessibility`, `Performance`), area (`Component: Map|Outlooks|Drawing-Tools|Export|UI|Storage`), priority (`P0`-`P2`, `Priority: *`), `Emergency`, `dependencies`, plus automation labels (`opencode-audit`, `opencode-audit-eligible`, `backport-2.x`, `backport-conflict`). Several roadmap-style labels (`reliability`, `ecosystem`, ...) come from another project's template and are unused; ignore them. The `Component: Map` description still says Leaflet; the map is OpenLayers.
- `main` is protected by a repository ruleset (not classic branch protection, so the branch protection API returns 404): required status checks, code scanning, and resolved review threads before merging. List it with `gh api repos/WxboySuper/Graphical-Forecast-Creator/rules/branches/main`.
