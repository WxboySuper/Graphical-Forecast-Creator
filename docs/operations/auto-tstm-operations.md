# Auto-TSTM operations

Operational notes for the cached Auto-TSTM server API introduced in TSTM-03 (#474) and hardened in TSTM-04 (#475).

> **Currently off everywhere.** `TSTM_GENERATION_ENABLED` and `TSTM_INGESTION_ENABLED` are `"false"` in `deploy/common-deployment-config.json` and `deploy/staging-deployment-config.json`, and the client kill switch (`src/config/autoTstmDisable.ts`) is on. The generator now reads the SPC REFS calibrated thunder product (`refsct/`, the HREFCT replacement) instead of the retired HREF source; #1852 tracks the migration and #1912 tracks hosting. To re-enable: flip the client kill switch to `false`, set both server switches to `"true"` in the target deployment config, provision a JPEG2000-capable ecCodes on the host (below), and confirm the hosting path from #1912.

## Source product (SPC REFS ``refsct``)

The generator (`server/weather/generate_tstm.py`) downloads from `https://nomads.ncep.noaa.gov/pub/data/nccf/com/spc_post/prod/spc_post.<YYYYMMDD>/refsct/spc_post.t<HH>z.refsct_<period>.f<NNN>.grib2`:

- Cycles: 00/06/12/18Z, forecast hours to +60. The directory only keeps about two days of cycles, so ingestion must run at least daily to stay current.
- Periods and frame windows (verified against live GRIB step ranges, 2026-12-14): `1hr` fNNN covers (NNN-1, NNN]; `4hr` fNNN covers (NNN-4, NNN]; `full` fNNN covers [NNN, the next 12Z strictly after its start], capped at run+60. So a 12Z cycle uses `full` f000 for Day 1 and f024 for Day 2, an 18Z cycle uses f000 for Day 1 (ends at the next 12Z, +18), a 00Z cycle uses f012, and a 06Z cycle uses f006. The generator tries `full`, then `4hr`, then `1hr`, then the previous 6-hourly cycle, in that order.
- Posting: files appear in batches from about 2 hours after the cycle; late-hour `full` frames take up to about 4 hours. Ingestion polls every 30 minutes and overwrites a fallback-period cache entry once the `full` frame posts.
- Field: `tstm` Thunderstorm probability, percent units, on the SPC_POST 185x129 Lambert grid (about 40 km spacing). Thresholds are unchanged from the HREF era (core 0.30, support 0.10) pending a maintainer meteorology review of REFS calibration.
- Measured live (2026-12-14, cold cache): about 10 KB downloaded per day/period (one `full` frame), 3-11 s runtime per generation, and about 175 MB peak memory.

GRIB decoding needs ecCodes with JPEG2000 support (these files use JPEG2000, WMO DRT 40). The pip `eccodes` wheel on Windows cannot decode them; on Linux the wheel copy may also lack JPEG support. Use a host ecCodes instead: on Debian/Ubuntu install `libeccodes-dev` and run the generator with `FINDLIBS_DISABLE_PACKAGE=yes` and `FINDLIBS_DISABLE_PYTHON=yes` (the same setup as the mesoscale ingest workflow), or run under a conda-forge environment, which `configure_conda_grib_runtime()` in the generator supports on Windows. `server/requirements.txt` pins `eccodes==2.41.0` to match the mesoscale ingest pin.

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

`GET /api/tstm/status` returns a public-safe summary:

- `ingestionEnabled` — whether `TSTM_INGESTION_ENABLED=true` on this process
- `cache.day1` / `cache.day2` — per-period availability with `available`, `stale`, `reason`, `run`, `ingestedAt`, and `effectiveEnd` when known

Use this endpoint (or server logs prefixed with `[tstm-ingest]`) to confirm ingestion health. Expected ingestion skips log at **info** level and do not report to Sentry.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `TSTM_GENERATION_ENABLED` | Deployment capability switch (`true` to allow gated routes) |
| `TSTM_INGESTION_ENABLED` | Start the scheduled ingestion loop |
| `TSTM_INGESTION_INTERVAL_MS` | Poll interval (default 30 minutes) |
| `TSTM_CACHE_DIR` | Cache root (default `server/cache/tstm`) |
| `TSTM_GENERATION_TIMEOUT_MS` | Python worker timeout |
| `SERVER_TARGET` | Cache partition (`local`, `beta`, `staging`, `production`) |
| `EMERGENCY_DISABLED_CAPABILITIES` | Immediate disable override (see emergency runbook) |

## Client behavior

`requestLatestTstmData()` in `src/utils/tstmGeneration.ts`:

- Returns parsed guidance on success
- Returns `null` for expected `cache_miss`, `cache_stale`, and disabled responses (no thrown errors, no Sentry noise)
- Marks the server capability unavailable when the standard disabled gate message is returned

### Preview / apply flow (TSTM-05)

On release builds with `autoTstm` exposure enabled and `TSTM_GENERATION_ENABLED=true` supplied by the target deployment config:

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
