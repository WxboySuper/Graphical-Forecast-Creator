# Telemetry operations

The web app sends privacy-gated product events to the `gfc-telemetry` Cloudflare Worker. The marketing site sends only the consent-free visit counter. The app also sends a consent-free visit counter and one authenticated daily-active ping per browser day.

The client contract lives in [`src/lib/telemetry/index.ts`](../../src/lib/telemetry/index.ts), with the event allowlist in [`events.ts`](../../src/lib/telemetry/events.ts). `VITE_TELEMETRY_BASE_URL` sets the build-time API base URL and defaults to `https://telemetry.gfcweather.com`.

## Data boundaries

- `/v1/visit` has no body or authentication and runs once per page load.
- `/v1/active` uses a Firebase ID token and stores only the last UTC day locally. It does not persist a user identifier.
- `/v1/event` runs only after consent is `granted`. Its payload contains an allowlisted event, an optional short safe detail, and app version. The desktop app adds a `platform` query marker (`desktop-windows`, `desktop-linux`, `desktop-mac`, `desktop-other`). The Worker stores it as a fifth Analytics Engine blob and reads a missing marker as `web`. Rows written before the marker have no fifth blob, and the admin dashboard reads them as `web`.
- The marker rides in the query string so a Worker that predates it still accepts the same request. A Worker that predates `desktop_launch` still answers 400 to that event name, and the client drops it. Deploy the Worker before a desktop build with this change.
- Product events must not include account identifiers, hashes, IP addresses, session identifiers, forecast content, free text, raw URLs, or error messages.
- Account progress metrics remain a separate feature using `/api/metrics/event`.

The app resets legacy `gfc-analytics-enabled=true` to `unset` because the old Umami opt-in does not carry over. A previous `false` value becomes `denied`, preserving the explicit opt-out. Both legacy values are removed after migration. Consent changes sync between open tabs through the browser storage event.

## Live and beta channels

The Worker picks the channel of each `/v1/visit` and `/v1/active` ping from its `Origin` header. It needs no app change.

| Origin | Counted as |
|--------|------------|
| `https://beta.gfcweather.com` | beta (`beta_visit`, `beta_active`) |
| Other allowed production origins (`app`, apex, `www`, `gfc.weatherboysuper.com`) | live (`visit`, `active`) |
| No `Origin` header | live, as before |
| `localhost` / `127.0.0.1` | accepted with the same 204, not counted |

Live and beta have separate dedupe hashes, so one visitor can count once on each channel. `/v1/event` is split by the app version instead: a version containing `-beta` is beta.

The daily digest headlines the live numbers, features, pages, trend and records. Its Beta section shows beta visitors, beta active users and beta top features. Days before the channel split mix both, because those pings were counted with the live kinds. The admin overview still shows only the live kinds.

## Migration 0002 and deploy order

`cloudflare/telemetry/migrations/0002_beta_channel_kinds.sql` rebuilds `telemetry_daily_counts` and `telemetry_dedupe` to allow the beta kinds. It keeps every existing row, the index, and the count trigger.

- The deploy path applies migrations before the Worker. `gfc-telemetry` is production-only, deployed from the latest `stable/X.x` through `deploy-main-to-vps.yml` (approval-gated, only when its watch paths changed) or `deploy-workers.yml` with `target=production`. Beta does not deploy it.
- Migration first, old Worker still running: old code writes only live kinds, which the new table still accepts. Pings during the rebuild may fail or miss the count, so keep the window short.
- Worker first, migration not yet applied: beta pings are dropped silently. The Worker uses `INSERT OR IGNORE`, so the CHECK failure returns no error and the ping still gets a 204. Live counting is unaffected. The pipeline order avoids this, but a manual `wrangler deploy` can hit it, so apply the migration first.
- Rolling back the Worker is safe after the migration; the new table is a superset of the old one.

## Verification

Run `pnpm exec jest --runInBand src/lib/telemetry/index.test.ts src/instrument.test.ts` and verify the app CSP permits the telemetry origin under `connect-src`. The marketing Worker CSP has its own matching test.
