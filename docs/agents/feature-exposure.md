# Feature flags

Source of truth: `server/flags.json`, read by the client (`src/config/flags.ts`) and the server (`server/lib/flags.js`). Lifecycle script: `pnpm flags`. Deployment env switches live in `deploy/*-deployment-config.json`.

## Model

A flag is a named value per build target (`local`, `beta`, `staging`, `production`). Read it with `flag('name')` on the client (the compiler rejects unknown names) or `resolveFlag('name', target)` on the server. A target with no value written gets the flag's `default`, so production is on only when the entry says so; turning production on is a one-line reviewed diff.

Two kinds, same file:

| Kind | Purpose | Rules |
|------|---------|-------|
| `dev` | Hide unfinished work from production | `default: false`, required `removeBy` (a version like `2.1.0`, or a line like `2.x`), temporary |
| `switch` | Long-lived kill switch | `default: true` (or a fallback variant), `owner`, one-line `runbook`, permanent |

A value is `true`/`false`, or a string for a variant (the value types must match `default`). A flag with `capability` is server-backed: it is live only if the registry value is on **and** the deployment env switch (`<capability>=true`) is on **and** it is not in `EMERGENCY_DISABLED_CAPABILITIES`. The override can only disable; if it cannot be read, the baked-in value stands. A Workers/KV runtime override is not built yet: `capabilityStatus.js` is the seam.

`GET /api/capabilities/status` returns only `{capabilities:{KEY:{available,reason}}}`; reasons are `available`, `registry_disabled`, `deployment_disabled`, `emergency_disabled`, `unknown`. Never add fields (see [public-status-schema](../public-status-schema.md)).

## Lifecycle

```
pnpm flags                 list flags: kind, owner, per-target values, removeBy, code references, overrides
pnpm flags add <name>      scaffold a dev flag (off except local); adding by hand is one registry line
pnpm flags keep <name>     promote a dev flag to a permanent switch (needs --owner and --runbook, and the flag on everywhere)
pnpm flags retire <name>   remove the flag; the compiler and the printed list show what still names it
pnpm flags check           validate the registry; fails when a dev flag is past its removeBy (CI)
```

## Adding a flag

1. Add one entry to `server/flags.json` (or `pnpm flags add <name>`), then guard the code with `flag('name')`, `<FeatureBoundary feature="name">`, or `useFeatureEffect`. Gate routes, nav, lazy chunks, timers, and fetches before the first slice merges.
2. Gated page routes go in the table in `src/routing/buildFeatureGatedRoutes.tsx`; navigation items carry `feature: 'name'`; workspaces carry `exposureKey`.
3. Server-backed: add `capability` and `label`, gate the route with `createServerCapabilityGate`, and set the deployment switch in `deploy/*-deployment-config.json` on the ref you deploy.
4. Baseline per-target tests are derived from the registry (`src/config/flags.baseline.test.tsx`, `server/lib/flags.test.js`). Write a test only for feature-specific behavior, using `withFlag('name', value, target?)` from `src/testing/flags.ts`.
5. Flipping a target on is its own reviewed change. Retire or promote the flag before its `removeBy` release.

`removeBy: "2.x"` means the flag lives until the 2.x line ends: it is past due only once the package reaches the next major's release (`3.0.0`), so it never trips on a 2.1 or 2.2 minor. Use it for flags on features that may ship in a minor release. `pnpm flags check` does not enforce `removeBy` on `stable/*` branches, which only carry backports of `main`'s flags; expiry is enforced on `main`.

Premium rule: if operating the feature costs money (for example cloud storage) it is a premium candidate; otherwise free. Core features are always free. A client flag never bypasses server-owned entitlement checks (`/userEntitlements/{uid}.premiumActive`, Firestore capability flags).

## Workspace flags

- `winterWorkspace` is a `dev` flag (`server/flags.json`): default `false`, enabled for `local`, `beta`, and `production`, off and failing closed on `staging`. It gates `/forecast/winter` route registration, the Forecast menu link, the lazy `WinterPage` chunk, and server acceptance of Winter cloud saves (`server/cloud-cycle-payload.js` / the beta Worker). A direct visit while the flag is off renders the unavailable-workspace page instead of loading Winter code.
- Inside the flag-gated Winter workspace, map-image export reuses the shared `exportMap` switch through `useExportMap`; JSON export is local-only. Neither export path adds validation limits on Winter windows, categories, or thresholds.

Premium upgrade survey preview: a signed-in user can preview the one-time Premium upgrade survey by setting localStorage `gfc.premiumSurvey.preview` to `1`, or by visiting any app URL with `?premiumSurveyPreview=1`, which stores the key and strips the parameter. Preview mode waives the paid Premium check and the already-answered check, but still requires a signed-in user, the `feedback` flag, and no blocking modal, telemetry consent prompt, or post-upgrade grace. Answers submitted in preview from an account without paid Premium carry a `[Premium survey preview]` suffix so they can be excluded from survey results. Remove the key and reload to turn preview off. No account identifier is hardcoded for preview access.

## Share links

`shareLinks` ([#2038](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/2038)) is a `dev` flag, on for `local` and `beta`. It is not part of v3.0: keep `staging` and `production` off. The API exists only on the Clerk+D1 Worker, which picks its registry target from the `GFC_FLAG_TARGET` var (unset or unknown reads as `production`). While off, `/api/share-links` and `/api/shares/{id}` answer 404; account deletion still removes stored links.

- Severe shares include selected forecast days. Mesoscale requires `mesoscaleWorkspace` on creation and read. Share from Discussion to publish all areas and the discussion with default hazard colors. Model context, editor IDs, timestamps and custom styles stay private. The owner list uses the creation date and an empty day list. Custom layers belong to individual forecast days and are not supported yet.
- Owner routes (signed in, no premium): `POST` and `GET /api/share-links`, `DELETE /api/share-links/{id}`. Public read: `GET /api/shares/{id}`, `noindex`, the same 404 for expired, revoked and unknown links.
- Limits: 7 days, 3 active per account (409 `cap_reached`), 750,000 bytes per stored snapshot, 10 creations/min per user, 120 reads/min per client. `cloudflare/share-snapshot.mjs` is the snapshot schema.
- Storage: D1 table `share_links` (migration `0009`). Expired rows are deleted on the owner's next creation and by the Worker's scheduled purge.
- Viewer: `/share/{id}` (`src/features/shareLinks/`), registered only when the flag is on. It reads the public route without a session, never writes to the forecast store, and is `noindex` (page meta and `public/_headers`). The app's first-visit agreement gate applies to it. `share_link_opened` and `share_link_unavailable` are consent-gated, so they undercount viewers.

## Auto-TSTM (only current server-backed capability)

- Flag `autoTstm`, env `TSTM_GENERATION_ENABLED`, ingestion `TSTM_INGESTION_ENABLED`.
- Routes `GET /api/tstm/latest`, `/api/tstm/status`: no auth, 120/min/client, cache-only. Interactive requests never start generators.
- Error `reason`s: `cache_miss`, `cache_stale`, `cache_corrupt` (404), `unavailable` (503). Never leak paths/stderr/stacks.
- Emergency disable: set `EMERGENCY_DISABLED_CAPABILITIES=TSTM_GENERATION_ENABLED` in the host `.env` and restart pm2. Disable-only. Stop ingestion with `TSTM_INGESTION_ENABLED=false`. Runbook: [emergency-feature-disable](../operations/emergency-feature-disable.md), ops: [auto-tstm-operations](../operations/auto-tstm-operations.md).
- Beta serving: the `gfc-beta` Worker delegates `/api/tstm/latest` and `/api/tstm/status` to `cloudflare/tstm-worker.mjs` reading the `gfc-tstm` R2 bucket. It reports the capability available only when its `TSTM_GENERATION_ENABLED=true` var and `TSTM_BUCKET` binding are present and the emergency override is off. Set the same emergency var on the `gfc-beta` Worker to disable beta fast.

## Premium trial

`PREMIUM_TRIAL_ENABLED` is a server runtime switch. The server defaults it off unless the deployment sets it. The v3 production Worker (`cloudflare/wrangler.production.clerk-d1.jsonc`) and the beta Worker set it to `true`; the previous production Worker leaves it off. The marketing build shows the trial on the pricing page by default. Build it with `PREMIUM_TRIAL_ENABLED=false` to hide the trial there. Billing config advertises it to the signed-in account UI only when enabled. Existing Stripe trial lifecycle events continue to update entitlements if new trial signup is disabled.

The Worker reserves the account and normalized verified email in D1 while Stripe Checkout is open. The legacy server queries the same D1 database through the Cloudflare API. Before enabling legacy trial signup, give the server the matching account and database IDs in `PREMIUM_TRIAL_D1_ACCOUNT_ID` and `PREMIUM_TRIAL_D1_DATABASE_ID`, plus a scoped `PREMIUM_TRIAL_D1_TOKEN`. Clerk accounts linked to a legacy account use the same account key as Firebase. Trial records are consumed only after Stripe reports a trial and survive account deletion.

Stripe must deliver Checkout completion and expiration, subscription lifecycle, and invoice events to the billing backend that owns the account. Active paid accounts apply the trial to their existing subscription. A paused trial keeps its saved products available to read and Premium writes locked. The account page can open a Stripe card setup session to resume billing.

The Worker's daily schedule queues the seven-day, three-day, and paused reminders in D1. With the trial enabled and `PUBLIC_ORIGIN` configured, the same job can deliver queued reminders through Cloudflare Email Sending with the `send_email` Worker binding `PREMIUM_TRIAL_EMAIL`. Delivery does nothing when that binding is missing. The binding is declared in the beta and production Clerk+D1 Wrangler configs, restricted to sending from `contact@gfcweather.com`, but it takes effect only after a future deploy. gfcweather.com is onboarded to Cloudflare Email Sending. Messages are sent from `contact@gfcweather.com`, and replies go to `contact@gfcweather.com`.

Apply D1 migration `0012_premium_trial_reminder_delivery.sql` before configuring delivery. The Worker skips reminders for missing accounts or accounts without a current verified email. The daily job also handles paused reminders queued by the webhook. Each reminder gets one delivery attempt. Failed or interrupted attempts stay out of subsequent batches because the email binding may have accepted the message before the Worker recorded the result.
