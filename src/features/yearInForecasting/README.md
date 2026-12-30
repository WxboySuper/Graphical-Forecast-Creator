# Year in Forecasting: SHIFT 2026

Personal recap for issue #1858 at `/year-in-forecasting`. The `yearInForecasting`
flag (`server/flags.json`, default false) controls exposure: on for the local and
beta and production targets. Merge this switch only on release day, so both launch together.

## Review locally

Development builds use invented fixtures. Open
`/year-in-forecasting?localBetaBypass=true&localTestAccount=free` for dense data.
Add `&data=sparse` for a short story. The Review drawer changes the fixture, voice,
motion setting and active scene. `?motion=reduce` forces reduced motion;
`?voice=discussion` selects the discussion voice. Production ignores fixture switches.
Fixture mode disables the cloud and account-metric readers, even when signed in.

Signed-out visitors see the generic recap. Development `?view=generic` opens that
recap before the auth gate. Its NOAA/SPC and community figures remain fixed at the
December 20, 2026 cutoff in `genericData.ts`; do not refresh them.

## Data and access

`useYearRecapData.ts` is the production/fixture seam. Production always asks for
2026, including after New Year. `data/useYearInForecastingData.ts` combines:

- The account-scoped local forecast ledger and grade cards. Local ledger retention
  still applies. Strict reads distinguish missing storage from unreadable storage.
- The account's cloud cycles, through `data/useCloudHistory.ts`. It calls the same
  `listCloudCycles` and `loadCloudCycle` services used by `useCloudCycles`, directly.
  The editor hook's `loadCycle` also updates selection, so it must not be used here.
  Only 2026 payloads are read. No editor dispatch, cloud-selection change, storage
  write or metric event occurs while loading history.
- All-time counters from `useUserMetrics`. These never enter a 2026 sum.

Severe and Custom cloud payloads are deserialized and passed to `buildLedgerEntry`.
`mergeYearLedger` keeps one complete snapshot per workspace and forecast date. The
newest save wins, including a newer cleared cloud forecast; cloud wins timestamp
ties. It does not merge removed days or hazards back into a newer save.
Winter copies with drawn areas count as forecasts. Winter has named windows rather
than outlook days, so those copies add no invented outlook-day count or severe
hazard mix. Their dates still appear on the calendar and in monthly counts.

Cloud payload failures preserve readable copies and local history. Source notes
appear on the cover. Late responses from a previous account are discarded, and the
page remounts the recap when the account changes.

| State | Result |
|---|---|
| Signed out | Generic recap |
| Any source loading | Loading gate, never generic |
| At least one 2026 forecast or grade card | Personal story |
| Any positive supported account total | Personal story, even without local history |
| All sources read successfully, no data | Generic recap |
| A source failed and nothing else has data | History-unavailable gate |
| A source failed but other data exists | Personal story with a source note |

## Account counter audit

Every displayed counter has an active increment path. Zero, negative and non-finite
values are omitted. These values describe recorded events, not a complete census
of all activity since account creation.

| Display label, always all-time | Field | Writer and meaning |
|---|---|---|
| Active days | `totalActiveDays` | `server/metricsValues.js` active-date update, one increment per recorded active date |
| Forecast saves / exports | `cyclesCreated` | `cycle_saved` from `ForecastPage.tsx` and `forecastPageController.ts`; counts saves/JSON exports, not unique forecasts created |
| Cloud saves | `cloudCyclesSaved` | `useCloudCycles.ts` emits `cloud_cycle_saved` on successful saves, including repeat saves |
| Discussion saves | `discussionsWritten` | `DiscussionPage.tsx` emits `discussion_saved` on save, including edits |
| Verification runs | `verificationSessionsRun` | `VerificationMode.tsx` emits `verification_run` for verification runs |

The server event map is in `server/metricsValues.js`. No requested counter was
removed because all five have writers. `activeDayStreak` is not used as the 2026
forecast streak: those measures describe different activity.

## Story order and gates

Dense fixtures show all 19 chapters. Sparse fixtures show 11. There are no
cross-user rankings, estimates or general severe-weather chapters in the personal
story. The late convective-season chapter describes the person's own forecasts.

| Order | Chapter | Required data |
|---|---|---|
| 1 | SHIFT cover and source notes | Any personal data |
| 2 | Saved-forecast tease, offset paper stack | At least one forecast |
| 3 | Forecast count-up | At least one forecast |
| 4 | Calendar heatmap | Recorded forecast dates, one cell per calendar date |
| 5 | Monthly rhythm, guess and animated bars | At least one forecast |
| 6 | Busiest month reveal, including ties | Forecasts in at least two months |
| 7 | Outlook-day count-up and day strip | At least one recorded outlook day |
| 8 | Streak chain | At least two consecutive forecast dates |
| 9 | Hazard guess and reveal | Recorded severe hazard mix |
| 10 | Every recorded centre on the US map | At least one valid hazard centre |
| 11 | Monthly focus journey | At least two monthly centres |
| 12 | SHIFT map comparison | At least two monthly centres |
| 13 | Grade distribution | At least one finite grade card |
| 14 | Grade timeline | Grade cards on at least two report dates |
| 15 | Best graded day | A graded card with product grades |
| 16 | Forecaster type and rule explanation | At least one forecast |
| 17 | All-time account activity | At least one positive account counter |
| 18 | Your April-July forecasts | At least one forecast in that window |
| 19 | Screenshot/download card | Any personal data |

A forecast is one workspace/date pair. Outlook days sum numbered days across
forecasts, so they are not unique calendar dates. The calendar and streak use
forecast dates, not save timestamps or sign-ins. Hazard shares count severe
hazard-day presence; a recorded hazard with a null centre still counts toward the
mix but adds no map dot. The dot map draws every retained centre in date order;
monthly journey centres remain aggregates and are labelled as such.

Grades are retained cards, including repeat runs, not distinct forecast days.
The distribution and timeline use recorded letters and scores. Neither claims
improvement or computes a new skill score. Missing grades never become zero.

## Design and interaction

SHIFT keeps bone paper, aubergine ink, magenta plate accents, lime offsets, the
original sliced wordmark, and the lucide Cloud brand mark. It uses GFC's own art.
The share card keeps both export sizes, 1080 x 1920 and 1080 x 1350, and adds
forecast-date count, active months, busiest month and grade-card count to the
personal summary. Account-only cards explicitly label their totals all-time and
do not assign a forecaster type or show an empty monthly chart.

Tap, swipe, wheel and arrow-key navigation still advance one scene. Progress and
scene labels follow the filtered chapter list. Count-ups, bars and dot reveals
are one-time animations. `prefers-reduced-motion` and the review motion switch
show final values immediately. Export always uses final numbers.

Map boundaries and fonts are bundled assets. `FootprintScene` reuses
`mapProjection.ts` and the loaded boundary paths. No external map provider is
added. Map/font failures settle with a warning and allow PNG export to proceed.

## Files and verification

- `data/buildYearData.ts`: yearly aggregates, dates, centres and grade observations.
- `data/personalHistory.ts`: merge, account labels and source gate.
- `data/useCloudHistory.ts`: read-only cloud loader and account-change cancellation.
- `PersonalScenes.tsx`, `PersonalCharts.tsx`, `FootprintScene.tsx`, `personalStory.css`:
  personal chapters and responsive visuals.
- `scenes.ts`, `SceneStage.tsx`: ordered data gates and scene composition.
- `shareCardModel.ts`, `shareCard.ts`, `shareCardBlocks.ts`: final PNG summary.
- `fixtures.ts`: made-up dense and sparse review records. Never real user data.

Run feature Jest tests, `npx tsc --noEmit -p tsconfig.app.json`, and ESLint on changed
TS/TSX files. Exercise every chapter at 360 x 640, 390 x 844 and desktop, including
both PNG sizes, reduced motion and normal motion. Offline review can use a Vite
fixture harness with `configFile: false` and `envDir: false`, intercepting all
non-local requests. Do not load credentials or live accounts for this review.
