# Year in Forecasting (theme: SHIFT 2026)

A Wrapped-style recap of a user's forecasting year at `/year-in-forecasting`, for issue #1858. It
is behind the dev flag `yearInForecasting` (`server/flags.json`, default false; on for the local and production targets; off on open beta. Merge the production switch only with the release),
registered in `src/routing/buildFeatureGatedRoutes.tsx`, and lazy-loaded so no other route pays
for its chunk.

## How to open

- `pnpm run dev -- --port 3104`, then `/year-in-forecasting?localBetaBypass=true&localTestAccount=free`
  for a local signed-in fixture, or `/year-in-forecasting?localBetaBypass=true` to see the
  generic recap as a signed-out visitor. Signed-out visitors never mount the personal recap or load
  its map data. Development builds use the sample fixtures for review; production reads the
  signed-in account's retained history for the current calendar year and ignores `?data=`.
- Query switches: `?voice=playful` (default) or `?voice=discussion`; `?motion=reduce`. In
  development builds only, `?data=sparse` selects the sparse sample fixture (dense is default).
- In development only, the **Review** button flips voice, data set, forced reduced motion, jumps
  between scenes, and lists the title rules. Production builds hide the button and never render
  the drawer.
- In development builds, `/year-in-forecasting?view=generic` opens the generic recap before the
  auth gate, whatever the auth state. It uses fixed SPC report data and lifetime GFC community
  totals from `genericData.ts` (cut off at `DATA_CUTOFF` there;
  never refresh past it); it does not call the account data seam or telemetry.

## Which recap a visitor sees

| Visitor | Auth / data state | Shows |
|---|---|---|
| Signed out | `signed_out` | Generic recap, last scene offers **Sign in** and **Make a forecast** |
| Signed in, fewer than 3 forecasts this year | `ready` with `forecastCount` 1 or 2 | Generic recap, last scene offers **Make a forecast** only (no sign-in) |
| Signed in, no history this year | `empty` | Generic recap, same signed-in last scene |
| Signed in, 3 or more forecasts this year | `ready` | Personal recap stage (`YearExperienceView`) |
| Auth or data still loading | `loading` | Loading gate; never the generic recap |
| Auth check failed, or data read failed | `error` | Existing error gate with retry or home link |
| Hosted sign-in disabled in this build | `disabled` | Existing "accounts are off" gate |

`PERSONAL_RECAP_MIN_FORECASTS` (3) in `YearInForecastingPage.tsx` sets the personal-recap threshold.
The check counts saved forecasts (`forecastCount`) for the recap year (2026) only.

## SHIFT idea (2026)

The recap is a two-plate offset print whose plates slipped during the run: warm bone paper,
aubergine ink, a hot magenta plate and an acid lime ghost plate, with hard offset shadows instead
of glows. The custom **SHIFT** wordmark is drawn from scratch as five chamfered slab polygons, then
sliced along a fault line so the top plate slips left and the bottom plate slips right over
misregistered ghost impressions; the same slice, ticks and offset plates recur on the map trail,
in the reveal stamps, across scene composition, and on the share card. One continuous map world
still stays behind every scene while the camera travels the year's monthly focus centres, and in
the SHIFT payoff scene the same real map appears as two separate columns — January on the left
and July on the right — that start pushed together like stacked plates, slip apart into their own
columns with tags below, and leave a measured fault gauge in the gap (about 1,110 miles).

### Logo

The brand mark is the app's own top-bar icon: lucide `Cloud` inside a rounded square matching
`.app-navbar__brandMark` from `src/components/Layout/NavbarSections.tsx` (`BrandSection`). The DOM
renders `<Cloud />` from `lucide-react` directly in `ChromeBar.tsx`; the canvas renderer uses the
same lucide path data in `brand.ts` / `shareCardPaint.ts`. The owner's personal
thundercloud-with-W logo is never used.

## References and what was borrowed

Researched before the redesign; borrowed ideas only, never layouts, branding or assets.

- **Spotify Wrapped** — [Designing 2025 Wrapped](https://spotifyselects.substack.com/p/designing-2025-wrapped-turning-a)
  and [Wrapped 2026 topographic identity](https://the-brandidentity.com/project/why-spotify-looked-to-topographic-maps-for-the-wrapped-2026-identity).
  Borrowed: each scene is one bold, full-bleed visual beat rather than a card in a grid, a single
  motion/print language runs through every screen and the shareable story card, and the concept is
  allowed to shape the typography. Left: gradients, artist photography, audio-reactive shapes, and
  platform-specific fonts; SHIFT's plates and slice are built from the forecast map and the theme.
- **Strava Year in Sport** — [Year in Sports story interaction sequence](https://60fps.design/shots/strava-year-in-sports-review-story-interaction-sequence)
  and [built with Rive](https://rive.app/blog/strava-year-in-sport-built-with-rive).
  Borrowed: the story chapter pacing (tap/scroll advances one beat at a time), a map-led journey
  where the camera follows the year, and a guess-then-reveal quiz moment that keeps the viewer
  participating. Left: 3D flyover terrain, brand red, sports-specific flames/heatmaps and
  kudos-style social stats.
- **Duolingo Year in Review** — [behind-the-scenes engineering](https://blog.duolingo.com/year-in-review-behind-the-scenes/)
  and [2025 recap animation](https://60fps.design/shots/duolingo-2025-recap-animation).
  Borrowed: a strong editorial voice that can switch between playful and straight-talking (the
  Playful/Discussion voices here), small interactive choices before a reveal, and ending on a
  shareable card with a size switch. Left: character illustration, bright app colour, percentile
  comparisons and streak-as-mascot art.
- **Letterboxd Year in Review** — [personalized summary FAQ](https://letterboxd.com/journal/2025-letterboxd-year-in-review-faq/).
  Borrowed: the poster-first share card — big numbers as display graphics, a short plain-spoken
  summary line, and a month-by-month bar strip — treated as a printed object rather than a UI
  panel. Left: collage of watched posters, ratings, community round-ups and star imagery.

## Colour: Offset Press (SHIFT 2026)

- Paper `#efe5d3`, deep paper `#e1d2b7`, lifted paper `#f7f0e3`
- Ink `#231426` (aubergine-black), plum `#2a1730`
- Magenta plate `#e82e82` / deep `#b3185e`
- Lime ghost plate `#c9e63c` / deep `#7c9612`
- Hazard mix uses categorical emerald `#2f9e68` (hail), magenta `#e82e82` (wind) and violet
  `#7a55d6` (tornado). No navy/cyan field and no yellow/orange/red official-risk colours; land
  areas on the map never use warning hues.

## Round 3: calm controls, eased colour, and motion

The SHIFT personality stays: cream paper, the stacked offset SHIFT lettering, the two-map SHIFT
scene, the share card poster, and the distinct scene compositions. What changed in round 3:

- **Quiet controls.** No hot-pink filled buttons. Top-bar controls are hairline outline pills
  (`Playful`/`Discussion` segmented pill, `Review` pill) with an ink active state; `Skip to my
  card` is a quiet text link with an arrow instead of a filled button; the footer uses 36 px round
  previous/next arrows with a hairline pill of scene dots; scene/review/format/download buttons
  are outline or flat ink with no hard offset shadows and no uppercase display weight.
- **Supporting UI adapted from prototype B.** Added the thin top progress rail with a padded
  `05 / 10` counter and the keyboard/swipe hint beside it; scene dots use named labels (`Go to
  scene 3: Forecasts by month`) plus tooltips; previous/next are round outline arrows; header
  toggles and cards use hairline borders and low-key paper fills. Only the presentation was
  adapted — D keeps its own state-driven scene index, keyboard, wheel, swipe, and skip navigation
  (B's scroll/observer navigation was not copied).
- **Less pink and lime.** Pink no longer fills buttons, tags, feedback blocks, badges, progress
  bars, or card panels. It remains as a small accent on the SHIFT wordmark ghost plate, the cover
  year shadow, the peak month bar, the grade stamp offset, hazard wind, map trail/focus marks, and
  the split scene's tiny stat dot. Lime appears as tiny eyebrow squares, the brand mark tint, map
  trail ghost, and thin accent rules. Supporting panels (teaser strip, stats rules, feedback,
  journey copy/rail, split tags, hazard plates, grade card, inputs, rules panel, card preview)
  use hairline `rgba(35, 20, 38, 0.2)` borders, flat paper lifts, and soft shadows instead of
  stacked colour shadows.
- **Kept deliberately.** The share card canvas is unchanged so the poster look stays identical.
  The custom SHIFT lettering and the two-map split scene keep their offset-print treatment; the
  type-reveal misregistration was eased slightly (4 px / 3 px) but not removed. Navigation logic is
  D's own and works for every scene.

### Motion report

All motion is one-time or user-triggered, and reduced motion (`prefers-reduced-motion: reduce` or
`?motion=reduce`) shows the same information with no motion.

| What moves | Trigger | Duration / timing | Reduced motion |
|---|---|---|---|
| Scene enter (opacity + 6 px rise) | Scene change | 0.35 s ease-out | No animation |
| Top progress fill | Scene change | 0.35 s width ease | Transition removed |
| Footer dot active pill | Scene change | 0.25 s width/colour | Transition removed |
| Totals count-up (0 to value) | Entering numbers scene | 0.7 s per number, staggered 0.12 s / 0.26 s / 0.40 s | Real values shown immediately; no rAF |
| Rhythm bars grow after guess | Picking/skipping a month | 0.55 s ease-out, per-month delay up to 0.31 s; feedback rise 0.3 s | Final bar heights and feedback immediately |
| Hazard mix fills after guess | Picking a hazard | 0.04 s delay, 0.65 s ease-out, stagger 0.08 s / 0.16 s; feedback rise 0.3 s | Final fills and feedback immediately |
| Journey camera + trail draw | Entering journey / Replay path | 0.65 s intro, then 11 segments of 0.92 s move + 0.18 s pause (about 12.75 s total; camera ease tau 0.42 s) | Camera snaps to final framing, full trail/stops shown, Replay hidden |
| Map camera easing between scene frames | Scene change | Exponential ease, tau 0.85 s | Camera snaps |
| Split plates slip apart + gauge fade | Entering SHIFT scene | 0.55 s delay, 1.05 s slide (18% slip); connector/label fade 0.35 s at 0.85 s / 0.95 s delays | Plates start separated, gauge visible, no transitions |
| Graded card reveal (opacity + 6 px rise) | Entering graded scene | 0.2 s delay, 0.35 s / 0.4 s | Card shown immediately |
| Convective bars grow | Entering convective scene | 0.16 s delay, 0.6 s ease-out, stagger 0.07 s (max 0.21 s) | Final bar heights immediately |
| Forecaster type reveal (opacity + 8 px rise) | Entering type scene | 0.16 s delay, 0.4 s / 0.45 s | Name shown immediately |
| Rules panel rise, review drawer slide/fade | User opens panel/drawer | 0.25 s rise; 0.2 s / 0.25 s drawer | No animation |
| Hover/focus feedback | Pointer/focus | 0.15 s colour/border only; no movement | Colour only |

Removed the looping 2.4 s active-stop halo pulse from round 2. No infinite CSS animations remain;
the journey rAF loop ends and the map loop stops once the camera settles, restarting only when a
scene, viewport, stop, or reduced-motion input changes. On phones the Playful/Discussion switch
stays available as a compact segmented control with visible Playful and Discussion names beside
Review and Skip to my card.

## Data rules

- `useYearRecapData.ts` is the single data-source seam. Production calls
  `useYearInForecastingData(year)` (year is the recap year, 2026, also after New Year) and maps its
  `signed-out`, `empty`, and `ready` states to the page's existing gates. Development builds guard
  the dense/sparse fixtures in `fixtures.ts` and the `?data=` setting with
  `isFixtureDataEnabled()` (`__GFC_DEV_MODE__`), so fixture selection never ships as a user-visible
  option.
- `YearInForecastingPage.tsx` reads `useAuth` before mounting any recap. Signed-out visitors see the
  generic recap, auth-check failures offer a retry, and disabled hosted auth explains that no
  sign-in path exists. The map, assets, and personal recap data stay unmounted outside a ready
  personal recap.
- A signed-in user with fewer than 3 forecasts this year (including none) sees the generic recap
  with forecast calls to action, never a dead-end gate. Grades alone do not unlock the personal recap.
- `derive.ts`, `model.ts`, and `forecasterType.ts` only sum counts, find maxima, and measure
  distances between recorded values. There are no averages, hit rates, or scores.
- A missing value stays `null` or `0` as recorded, never zero-filled: sparse data has no hazard
  mix, no focus centres, and no best graded day. `scenes.ts` drops the journey, shift, hazard, and
  graded scenes when their input is missing (sparse plays 6 scenes instead of 10).
- Convective season is April to July (`CONVECTIVE_WINDOW_MONTHS`,
  months 3 through 6 zero-based).
- When a year has no busiest month yet (`peak` is null), the rhythm scene reveals the monthly
  chart immediately without a guess, highlight, or feedback, so the scene never becomes a dead end.
- Focus dots are coarse monthly centres, not forecast outlines and not location names.
- Optional usage events go through `trackEvent`: `year_in_forecasting_opened`,
  `year_in_forecasting_last_scene_reached`, `year_in_forecasting_guess` (`month-guess`,
  `month-skip`, `hazard-guess`), `year_in_forecasting_voice_switched` (`playful`, `discussion`),
  and `year_in_forecasting_card_downloaded` (`story`, `post`). Details are names only: no personal
  data, chosen month or hazard, forecast content, or account identity.

## Title rules (first match wins)

| # | Title | Rule |
|---|-------|------|
| 1 | Fresh on the Map | Fewer than 8 forecasts in the year. |
| 2 | The Seasonal Drifter | Monthly focus centres span 8° or more of latitude or longitude. |
| 3 | The Year-Round Regular | Forecasts in at least 10 of the 12 months. |
| 4 | The Sprint Forecaster | The busiest month holds at least 35% of the year's forecasts. |
| 5 | The Rhythm Forecaster | Every other year with 8 or more forecasts. |

Rules read usage and focus facts only (`getForecasterTypeFacts`). No rule reads a grade or any
skill signal. Dense sample: The Seasonal Drifter (14° latitude, 12° longitude span). Sparse sample:
Fresh on the Map (3 forecasts across 2 months).

## Files

| File | Role |
|------|------|
| `YearInForecastingPage.tsx`, `urlSettings.ts`, `YearExperienceView.tsx`, `YearRecapGate.tsx` | Auth gate, query-string switches, gate states, and the stage view composition |
| `useYearRecapData.ts` | Single data-source seam (real account history in production, dev-only fixtures for review) |
| `data/buildYearData.ts`, `data/useYearInForecastingData.ts` | Real account-history aggregation and hook |
| `ChromeBar.tsx`, `SceneFooter.tsx`, `SceneStage.tsx`, `sceneView.ts` | Chrome (lucide `Cloud` brand mark), scene navigation, scene picker, map-mode/frame mapping |
| `shiftLettering.ts`, `ShiftWordmark.tsx`, `shareCardShift.ts` | Custom SHIFT letterform geometry, SVG wordmark with slipped plates and ghost impressions, and the matching canvas renderer |
| `keyboardNavigation.ts`, `gestureMath.ts`, `useSceneGestures.ts`, `useSceneKeyboard.ts`, `useJourneyState.ts`, `useExperienceAssets.ts` | One-step navigation, journey playback state, and asset loading |
| `MapWorld.tsx`, `mapCamera.ts`, `trailDom.ts`, `MapTile.tsx`, `mapProjection.ts` | Continuous SVG map, camera math, trail DOM writes, non-overlapping split-scene tiles, Albers projection, vendored geodata loading |
| `InfoScenes.tsx`, `GuessScenes.tsx`, `MapScenes.tsx`, `CardScene.tsx` | Scene views (cover, totals, rhythm, journey, split, hazards, graded, convective, type, card) |
| `shareCard.ts`, `shareCardModel.ts`, `shareCardPaint.ts`, `shareCardTile.ts`, `shareCardBlocks.ts` | Canvas share card (story 1080x1920, post 1080x1350), distributed poster layout, blocks, and synchronous PNG export |
| `copy.ts`, `copyTypes.ts`, `copyNarrative.ts`, `copyRecap.ts`, `copyFeedback.ts` | Both voices, every number derived from the fixture |
| `fixtures.ts`, `derive.ts`, `forecasterType.ts`, `model.ts`, `scenes.ts`, `format.ts` | Pure data layer |
| `ReviewPanel.tsx`, `ReviewPanelParts.tsx`, `reviewTools.ts`, `brand.ts`, `fonts.ts`, `sceneHooks.ts`, `yearInForecasting.css` | Dev-only review drawer and dev gates, palette + lucide mark geometry, font loading, motion hooks, styles |
| `GenericYearView.tsx`, `genericData.ts`, `genericYearView.css` | Generic recap for signed-out and under-threshold visitors, with its fixed weather and community totals |

## Constraints and bundle impact

- No new dependencies. Map boundaries come from the vendored files in `public/geodata` through
  `GEO_BOUNDARY_SOURCES`; fonts are the two packages already in devDependencies (Bricolage
  Grotesque and IBM Plex Mono, loaded only on this route).
- Lazy feature output on a local build: about 96.3 kB JS (30.3 kB gzip) and 50.4 kB CSS
  (9.7 kB gzip), plus the two font families. The total JS budget check reports 3,805.0 kB raw
  across 85 chunks against the 4,000 kB limit, and `/year-in-forecasting` has its own 575 KiB
  Brotli route budget.
- The SVG map and the share card share the same projection and boundary paths, the SHIFT
  letterform geometry (`shiftLettering.ts` feeds both `ShiftWordmark.tsx` and
  `shareCardShift.ts`), and the lucide Cloud path.
- Reduced motion (system or `?motion=reduce`) snaps the camera, skips the journey playback, shows
  the split layers already separated with the gauge visible, and reveals bars without transitions.
  Export draws from the current model, never from an animation.
- Card export waits for fonts and map boundaries. A font load failure or four-second timeout and a
  map failure both settle with a visible status warning so export can proceed with fallback fonts
  or without map tiles rather than staying disabled.
- Each scene uses its own composition: cover poster (sliced wordmark + outlined year + ticket
  strip), totals ledger columns, full-width monthly seismograph chart, map-block journey with ink
  timeline rail, SHIFT split with side-by-side plates and fault gauge, square hazard choice plates
  and ledger bars, tilted double-plate grade stamp, placemat window bars, press-proof type title,
  and the card scene's offset-plate canvas preview.
