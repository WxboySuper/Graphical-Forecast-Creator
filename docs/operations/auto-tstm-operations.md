# Auto-TSTM operations

Operational notes for the cached Auto-TSTM server API introduced in TSTM-03 (#474) and hardened in TSTM-04 (#475).

> **On for beta and for v3 production.** Both serve cached guidance from R2 (below). Each Worker needs `TSTM_GENERATION_ENABLED=true` plus its `TSTM_BUCKET` binding, with no emergency override: beta uses `gfc-tstm`, production (`wrangler.production.clerk-d1.jsonc`) uses `gfc-production-tstm`. Production goes live only with the v3 cutover. The old VPS deployment keeps Auto-TSTM off in `deploy/common-deployment-config.json`. The generator reads the SPC REFS calibrated thunder product (`refsct/`, the HREFCT replacement).

**Production publishing.** The `publish-production` job in `tstm-ingest.yml` writes `gfc-production-tstm` when the repository variable `TSTM_PRODUCTION_PUBLISH_ENABLED` is `true`. The R2 API token in the repository secrets must have object read and write on that bucket. To disable production fast, set `EMERGENCY_DISABLED_CAPABILITIES=TSTM_GENERATION_ENABLED` on the `gfc-production-clerk-d1` Worker.

## Source product (SPC REFS ``refsct``)

The generator (`server/weather/generate_tstm.py`) downloads from `https://nomads.ncep.noaa.gov/pub/data/nccf/com/spc_post/prod/spc_post.<YYYYMMDD>/refsct/spc_post.t<HH>z.refsct_<period>.f<NNN>.grib2`:

- Cycles: 00/06/12/18Z, forecast hours to +60. The directory only keeps about two days of cycles, so ingestion must run at least daily to stay current.
- Periods and frame windows (verified against live GRIB step ranges, 2026-12-14): `1hr` fNNN covers (NNN-1, NNN]; `4hr` fNNN covers (NNN-4, NNN]; `full` fNNN covers [NNN, the next 12Z strictly after its start], capped at run+60. So a 12Z cycle uses `full` f000 for Day 1 and f024 for Day 2, an 18Z cycle uses f000 for Day 1 (ends at the next 12Z, +18), a 00Z cycle uses f000 for Day 1 (ends at that day's 12Z, +12), and a 06Z cycle uses f000 for Day 1 (ends at that day's 12Z, +6). The generator tries `full`, then `4hr`, then `1hr`, then the previous 6-hourly cycle, in that order.
- Convective anchor: ingestion passes `cycleDate` as the date of the 12Z that started the convective day containing the run, not the run's UTC date. A convective day runs 12Z to 12Z, so 00Z and 06Z runs anchor on the previous date (`cycle_date_for_run` in `scripts/tstm/publish.py`, mirrored by `cycleDateForRun` in `server/tstm-ingestion.js`). Day 1 then ends at the 12Z ending that convective day and Day 2 starts there, so the two windows are always consecutive. Passing the run's UTC date instead rolled Day 1 to tomorrow before noon UTC and mostly duplicated Day 2 (seen on beta 2026-12-15).
- Posting: files appear in batches from about 2 hours after the cycle; late-hour `full` frames take up to about 4 hours. Ingestion polls every 30 minutes and overwrites a fallback-period cache entry once the `full` frame posts.
- Field: `tstm` Thunderstorm probability, percent units, on the SPC_POST 185x129 Lambert grid (about 40 km spacing). Thresholds are unchanged from the HREF era (core 0.30, support 0.10) pending a maintainer meteorology review of REFS calibration.
- Measured live (2026-12-14, cold cache): about 10 KB downloaded per day/period (one `full` frame), 3-11 s runtime per generation, and about 175 MB peak memory.

GRIB decoding needs ecCodes with JPEG2000 support (these files use JPEG2000, WMO DRT 40). The pip `eccodes` wheel on Windows cannot decode them; on Linux the wheel copy may also lack JPEG support. Use a host ecCodes instead: on Debian/Ubuntu install `libeccodes-dev` and run the generator with `FINDLIBS_DISABLE_PACKAGE=yes` and `FINDLIBS_DISABLE_PYTHON=yes` (the same setup as the mesoscale ingest workflow), or run under a conda-forge environment, which `configure_conda_grib_runtime()` in the generator supports on Windows. `server/requirements.txt` pins `eccodes==2.41.0` to match the mesoscale ingest pin.

## Off-VPS hosting (R2)

The hosted path runs without the VPS, and beta uses it. The standalone `gfc-tstm` Worker is not deployed for beta. Instead, the `gfc-beta` Worker imports `cloudflare/tstm-worker.mjs` and delegates `/api/tstm/latest` and `/api/tstm/status` to it, after its own fail-closed gate. That keeps one copy of the R2 serving code and ships through the normal beta release (`deploy-workers.yml`), with no new hostname or zone route.

```
cron (gfc-mesoscale-scheduler, :07 and :37)
  -> workflow_dispatch tstm-ingest.yml   (backup schedule :17 and :47)
  -> scripts/tstm/publish.py             (runs generate_tstm.py --ingestion-mode per day)
  -> R2 gfc-tstm: tstm/v1/day1/full.json, tstm/v1/day2/full.json   (stable keys, overwritten)
  -> tstm-ingest.yml status-sync job (after successful publish)
     -> POST /api/internal/tstm-status-sync on gfc-beta (Bearer OPS_HEARTBEAT_SECRET)
     -> Better Stack status page + internal late-data incident (cron 3,33 * * * * is the backup)
  -> gfc-beta Worker delegates to cloudflare/tstm-worker.mjs
     (serves /api/tstm/latest and /api/tstm/status on beta.gfcweather.com)
```

- **Stable keys, no growth.** Each run overwrites one object per day. Publishing never deletes. Storage is at most two objects.
- **Last good data wins.** Nothing is written until the generated result is complete and inside the caps. A failed or partial run leaves the stored object alone. Partial includes an empty result with missing source hours: the generator must report a complete run with at least one checked hour and no missing hours before an empty feature list counts as a forecast. A complete run with no features (every checked hour loaded and no region reached the threshold) writes an empty outlook with the correct valid window, so a thunder-free day replaces the previous day's polygons instead of leaving them in place. An identical stored run, period and valid window is not rewritten, and an older run never replaces a newer one. Two narrow corrections override those guards: a result whose valid window differs from the stored window for the same run replaces it (the stored window can be an earlier rollover of the same source run, such as the noon transition, or a wrong window), and an older candidate may replace a newer stored run only when the stored window end is wrong for its own run. The generator result's `effectiveEnd` must also match the expected convective-day end for its candidate run or nothing is written. Objects written before window ends were recorded in R2 metadata count as differing and are rewritten once.
- **Hard caps** (constants in `scripts/tstm/publish.py`, mirrored in `cloudflare/tstm-worker.mjs`): 1 MiB per object, 2,000 features, and at most 8 objects under `tstm/v1/`. Going over any cap fails the run and writes nothing.
- **Gate.** The workflow job runs only when the repository variable `TSTM_INGEST_ENABLED` is `true`. Until then, the scheduler's dispatches are skipped, not failed.
- **Response contract.** The Worker answers the VPS routes with the same JSON and `reason` codes, so the app can point at it without a client change. Only the `full` period is stored, so `4hr` and `1hr` are misses. The Worker sends `Cache-Control: max-age=300` on guidance, 60 on misses, and reads R2 only on an edge-cache miss.

### Maintainer setup (done for beta)

1. **Create the R2 bucket** for guidance in the same Cloudflare account. Beta uses `gfc-tstm`.
2. **Repository secrets** (Settings, Secrets and variables, Actions):
   - `TSTM_R2_BUCKET`: the bucket name from step 1.
   - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`: already used by mesoscale. Their R2 API token must also have object read and write on the TSTM bucket. Check its scope, and widen it or create a second token limited to both buckets.
3. **Worker config (beta)**: no standalone deploy and no zone route. `cloudflare/wrangler.beta.clerk-d1.jsonc` binds `TSTM_BUCKET` to `gfc-tstm` and sets `TSTM_GENERATION_ENABLED=true`, so the normal beta release deploys the delegation. `cloudflare/wrangler.tstm.jsonc` stays a standalone template for a future production hostname (no Better Stack status cron on that worker; only `gfc-beta` registers `3,33 * * * *`). Do not add an `/api/tstm/*` route on `app.gfcweather.com` as part of beta work.
4. **Scheduler**: the `7,37 * * * *` cron ships with the next release of `gfc-mesoscale-scheduler`, through the existing `release-beta.yml` deploy. The existing `GITHUB_DISPATCH_TOKEN` covers the new dispatch.
5. **Enable ingestion**: set repository variable `TSTM_INGEST_ENABLED=true`, then run `tstm-ingest.yml` manually once and read its log. Expect `day N run ...: written` (or `not_ready` before SPC posts).
6. **Verify after the beta deploy** (see the check list below), with `curl https://beta.gfcweather.com/api/capabilities/status` reporting `available: true` and `curl https://beta.gfcweather.com/api/tstm/status` showing the stored days.

Known gaps: the Worker has no per-client rate limit on the Auto-TSTM read routes yet (the table above describes the VPS, 120 reads per minute). Tracked in #2285. There is no TSTM-specific health alert yet; a failed `tstm-ingest.yml` run emails the owner through GitHub, and the Worker's `/status` shows staleness.

**Beta gate and emergency disable.** The beta Worker reports `TSTM_GENERATION_ENABLED` as available only when `TSTM_GENERATION_ENABLED=true`, the `TSTM_BUCKET` binding is present, and `EMERGENCY_DISABLED_CAPABILITIES` does not list it. When the gate is off, `/api/tstm/latest` and `/api/tstm/status` answer `404` with the standard disabled message before any R2 read, and capabilities report `deployment_disabled` (or `emergency_disabled` when the override lists it). To disable beta fast, set `EMERGENCY_DISABLED_CAPABILITIES=TSTM_GENERATION_ENABLED` on the `gfc-beta` Worker (see [emergency-feature-disable.md](./emergency-feature-disable.md)). A later beta deploy from git rewrites Worker settings from `cloudflare/wrangler.beta.clerk-d1.jsonc`, so land the matching git change if the disable must stick. Rolling `gfc-beta` back to the previous version also restores the hard-disabled behavior.

**Post-deploy check.** After a beta release that includes this change, run:

```sh
curl -s https://beta.gfcweather.com/api/capabilities/status
curl -s https://beta.gfcweather.com/api/tstm/status
curl -s 'https://beta.gfcweather.com/api/tstm/latest?day=1&period=full'
curl -s 'https://beta.gfcweather.com/api/tstm/latest?day=2&period=full'
```

Expect `available: true` with reason `available`, a status body whose `cache.day1.full` and `cache.day2.full` report the stored runs, and guidance JSON (not `cache_miss`) on the latest routes when SPC has posted. A `404 cache_miss` on latest means ingestion has not written that day yet, not that the route is unwired.

### Cost check (Cloudflare pricing page, checked 2026-12-14)

Allowances: R2 10 GB-month storage, 1 million Class A and 10 million Class B operations per month, shared by all buckets on the account. Workers Paid includes 10 million requests and 30 million CPU-ms per month. Operations: `PutObject`, `ListObjectsV2` and `CopyObject` are Class A; `HeadObject` and `GetObject` are Class B; `DeleteObject` is free.

| Item | Mesoscale, existing (from [mesoscale-ingest-operations](../architecture/mesoscale-ingest-operations.md)) | TSTM, added | Total, realistic | Limit |
| --- | ---: | ---: | ---: | --- |
| R2 storage | about 0.66 GB | 2 objects, at most 2 MiB | about 0.66 GB | 10 GB, about 7% |
| R2 Class A | about 128,160 | about 300 (150 writes × LIST and PUT) | about 128,460 | 1,000,000, about 13% |
| R2 Class B | about 15,120 | 2,880 (2 HEAD per run, 1,440 runs) | about 18,000 | 10,000,000 |
| Workers requests | 2,280 scheduler crons | 1,440 TSTM cron, plus one per app read | depends on app reads | 10,000,000 |

Serving beta by delegating inside `gfc-beta` does not change these numbers. Each app read is still one Worker invocation, edge caching still caps R2 reads per colo to the same TTLs, and storage and ingest writes are unchanged.

Worst cases, with edge caching in place:

- **Class A ceiling** (every run wrote both keys): 1,440 LIST plus 2,880 PUT. Total about 132,480 (13%). The guards prevent this in practice.
- **Class B from public reads**: each colo reads each key at most once per 300 s. That is 17,280 per colo per month for the latest route. Status adds the same again if polled. Staying under 10 million needs fewer than about 578 colos seeing traffic in every window, or about 289 if status is polled at the same rate. An app this size will not reach that, but it is the one place the limit could be crossed, so the mitigation is a longer edge TTL or a Cloudflare cache rule in front of the Worker.
- **Worker requests**: edge-cache hits still count as Worker invocations, so reads count against the 10 million included requests. A zone-level cache rule would serve hits without invoking the Worker.
- **CPU**: not measured. At about 1 ms per request, 10 million requests stay under 30 million CPU-ms.
- **GitHub Actions**: 2,880 dispatched and scheduled runs per month. Confirm the repository is public (free minutes) before enabling it.

## Public read policy

Auto-TSTM exposes only cached, read-only guidance routes once the deployment enables the capability:

| Route | Method | Auth | Work when disabled |
| --- | --- | --- | --- |
| `/api/tstm/latest` | GET | None | Capability gate returns `404` before cache reads |
| `/api/tstm/status` | GET | None | Capability gate returns `404` before cache reads |
| `/api/capabilities/status` | GET | None | Always available; lists exposed server capabilities |

Interactive requests cannot start generator workers. Generation runs only through the process-owned scheduled ingestion loop. Disabled routes perform **no expensive work** (no cache reads beyond the gate).

Registry exposure (`autoTstm.exposure.*`) and deployment env (`TSTM_GENERATION_ENABLED=true`) must both be enabled before routes accept traffic. Emergency disable overrides are documented in [emergency-feature-disable.md](./emergency-feature-disable.md).

## Rate limits

| Route | Limit |
| --- | --- |
| `GET /api/tstm/latest` | 120 requests / minute / client |
| `GET /api/tstm/status` | 120 requests / minute / client |
| `GET /api/capabilities/status` | 120 requests / minute / client |

## Structured errors

Cached read failures return sanitized JSON with a machine-readable `reason`:

| `reason` | Meaning | Typical HTTP status |
| --- | --- | --- |
| `cache_miss` | No cached entry for the requested day/period | `404` |
| `cache_stale` | Cache exists but is past its valid window | `404` |
| `cache_corrupt` | Cache file exists but is unreadable or invalid | `404` |
| `unavailable` | Generator or upstream guidance is temporarily down | `503` |

Capability-disabled responses use the standard gate body and **do not** include internal `reason` codes.

Responses never include filesystem paths, Python stderr, stack traces, or other internal details.

## Operational health

`GET /api/tstm/health` (beta) checks both stored days. Availability problems (missing, corrupt, expired window, R2 errors) return **503**. When the only issue is late REFS guidance, the endpoint returns **200** with `{ ok: true, stale: true, late: [...] }` so Better Stack HTTP monitors stay green while operators still see lateness in the JSON body.

Day 1 lateness compares the stored `run` time to the newest REFS cycle whose late deadline has passed. For **06Z** and **18Z** that is the usual write time (about **2h10** and **2h40** after the cycle) plus **45 minutes** of grace. Temporarily ([#2240](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/2240)), **00Z** and **12Z** are late from **3h45** after the run (9:45 PM and 9:45 AM Central Standard Time, one hour later on the clock during daylight time) while saved REFS finish times are compared. Day 2 lateness still uses a flat **25-hour** limit on `ingestedAt`.

The `gfc-beta` Worker runs `cloudflare/tstm-worker.mjs` status sync on the `3,33 * * * *` UTC cron backup and on `POST /api/internal/tstm-status-sync`, which the `tstm-ingest.yml` `status-sync` job calls after a successful publish. The trigger requires `Authorization: Bearer <OPS_HEARTBEAT_SECRET>` and fails closed (`403`) when the Worker secret is unset or the token does not match; other methods return `405`. Cron and trigger runs share a five-minute D1 lease in `tstm_status_sync_locks` (migration `0005`), so an overlapping invocation skips instead of opening duplicate Better Stack reports, and an expired lease can be taken over. A successful trigger answers `200 {"ok":true}`, or `{"ok":true,"skipped":true}` when the capability, bucket, or Better Stack config is absent, the bucket cannot persist or read its ops state, or another run holds the lease; failures answer `500 {"ok":false}` and report to Sentry with a `triggered-` source tag. With Auto-TSTM disabled, both the trigger and cron run tracked-state teardown only. The sync posts a **degraded** public Better Stack status report and an **internal** e-mail incident when guidance is late-only, and mirrors Auto-TSTM monitor outages as a single **downtime** public report per outage. Before creating any of these, the sync looks for an open (unresolved) report or incident with the same title or summary and reuses it, so a create response without an id or a crash before the state write cannot duplicate it on a later tick. If that lookup fails, the sync creates nothing that run. Sync errors include a bounded, scrubbed Better Stack response body to aid diagnosis. State lives in R2 at `tstm/v1/ops/betterstack-state.json`. Beta deploys rewrite Worker **vars** from `cloudflare/wrangler.beta.clerk-d1.jsonc`, so set **all** Better Stack bindings as **Worker secrets** on `gfc-beta` (they survive deploy):

| Secret | Purpose |
| --- | --- |
| `BETTERSTACK_API_TOKEN` | Better Stack API bearer token |
| `BETTERSTACK_STATUS_PAGE_ID` | Status page id for public degraded/downtime reports |
| `BETTERSTACK_TSTM_RESOURCE_ID` | Affected resource id for Auto-TSTM on that page |
| `BETTERSTACK_TSTM_MONITOR_ID` | HTTP monitor id used to list open monitor incidents |
| `BETTERSTACK_REQUESTER_EMAIL` | Requester and resolver email for internal v8 incidents |
| `OPS_HEARTBEAT_SECRET` | Same random secret as the other ops heartbeats; authenticates the publish trigger. The beta deploy uploads it from the GitHub Actions secret |

GitHub Actions repository secrets for the publish workflow: `TSTM_STATUS_SYNC_TRIGGER_URL` set to `https://beta.gfcweather.com/api/internal/tstm-status-sync`, plus the existing `OPS_HEARTBEAT_SECRET`. The `status-sync` job skips when either is empty.

Example after generating `cloudflare/wrangler.beta.clerk-d1.generated.jsonc`:

```bash
printf '%s' "$BETTERSTACK_API_TOKEN" | pnpm dlx wrangler@4 secret put BETTERSTACK_API_TOKEN --config cloudflare/wrangler.beta.clerk-d1.generated.jsonc
printf '%s' "$BETTERSTACK_STATUS_PAGE_ID" | pnpm dlx wrangler@4 secret put BETTERSTACK_STATUS_PAGE_ID --config cloudflare/wrangler.beta.clerk-d1.generated.jsonc
printf '%s' "$OPS_HEARTBEAT_SECRET" | pnpm dlx wrangler@4 secret put OPS_HEARTBEAT_SECRET --config cloudflare/wrangler.beta.clerk-d1.generated.jsonc
# …repeat for BETTERSTACK_TSTM_RESOURCE_ID, BETTERSTACK_TSTM_MONITOR_ID, BETTERSTACK_REQUESTER_EMAIL
```

The daily `0 4 * * *` cron still runs Stripe cleanup and D1 retention only; only `3,33 * * * *` runs the TSTM status sync cron backup. A scheduled invocation with no `cron` field still runs the daily Stripe cleanup and retention path (legacy test/dev behavior).

API-created Better Stack status reports and updates intentionally set `notify_subscribers: false` so subscriber e-mail is not duplicated while operators still receive the internal v8 incident e-mail for late data.

Do not treat the late-only **200** health contract as fully live in operations until all five Better Stack bindings above and `OPS_HEARTBEAT_SECRET` are set on `gfc-beta` and deployed. Until then the scheduled sync skips Better Stack mutations, so operators only see lateness in `/api/tstm/health` JSON without the degraded public report or internal e-mail incident.

`GET /api/tstm/status` returns a public-safe summary:

- `ingestionEnabled` — whether `TSTM_INGESTION_ENABLED=true` on this process
- `cache.day1` / `cache.day2` — per-period availability with `available`, `stale`, `reason`, `run`, `ingestedAt`, and `effectiveEnd` when known

Use this endpoint (or server logs prefixed with `[tstm-ingest]`) to confirm ingestion health. Expected ingestion skips log at **info** level and do not report to Sentry.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `TSTM_GENERATION_ENABLED` | Deployment capability switch (`true` to allow gated routes). On the beta Worker this is a wrangler var next to the `TSTM_BUCKET` binding |
| `TSTM_INGESTION_ENABLED` | Start the scheduled ingestion loop |
| `TSTM_INGESTION_INTERVAL_MS` | Poll interval (default 30 minutes) |
| `TSTM_CACHE_DIR` | Cache root (default `server/cache/tstm`) |
| `TSTM_GENERATION_TIMEOUT_MS` | Python worker timeout |
| `SERVER_TARGET` | Cache partition (`local`, `beta`, `staging`, `production`) |
| `EMERGENCY_DISABLED_CAPABILITIES` | Immediate disable override (see emergency runbook) |

## Client behavior

`requestLatestTstmData()` in `src/utils/tstmGeneration.ts`:

- Returns parsed guidance on success, including a thunder-free empty outlook (`features: []`), which previews as zero polygons rather than unavailable guidance
- Returns `null` for expected `cache_miss`, `cache_stale`, and disabled responses (no thrown errors, no Sentry noise)
- Marks the server capability unavailable when the standard disabled gate message is returned

### Preview / apply flow (TSTM-05)

On release builds with `autoTstm` exposure enabled and `TSTM_GENERATION_ENABLED=true` supplied by the target deployment config (on beta, supplied by the beta Worker var in `cloudflare/wrangler.beta.clerk-d1.jsonc` together with the `TSTM_BUCKET` binding):

1. Forecast editor **Tools** tab exposes **Auto-TSTM** behind `ServerBackedFeatureBoundary`.
2. Opening the panel fetches `GET /api/tstm/latest` for the active Day 1/2 context.
3. Guidance renders on a separate map preview layer until the forecaster applies or cancels.
4. **Apply** dispatches one undoable `replaceTstmFeatures` replacement; **Cancel** clears the preview and closes the panel without applying.
5. Late cycle/day responses are ignored via `isCurrentTstmRequest` before preview or apply can mutate forecast state.

Controls stay absent when registry exposure or the server capability gate is off.

## Related docs

- [auto-tstm-beta-test-plans.md](./auto-tstm-beta-test-plans.md) — beta tester smoke and workflow plans
- [feature-exposure.md](../agents/feature-exposure.md) — the flag registry and Auto-TSTM capability
- [emergency-feature-disable.md](./emergency-feature-disable.md) — incident disable runbook
