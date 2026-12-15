# Year in Forecasting (prototype D, theme: SHIFT)

Self-contained prototype for issue #1858: a Wrapped-style recap of a user's forecasting year at
`/year-in-forecasting`. It is behind the local-only dev flag `yearInForecasting`
(`server/flags.json`), registered in `src/routing/buildFeatureGatedRoutes.tsx`, and lazy-loaded
so no other route pays for its chunk.

## How to open

- `pnpm run dev -- --port 3104`, then `/year-in-forecasting` (accept Terms and Privacy once),
  or add `?localBetaBypass=true` in local dev.
- Query switches: `?voice=playful` (default) or `?voice=discussion`; `?data=sparse`; `?motion=reduce`.
- The in-app **Review** button flips voice, data set, forced reduced motion, jumps between
  scenes, and lists the title rules.

## SHIFT idea

One continuous map world stays behind every scene while the camera travels the year's monthly
focus centres from January to December. In the payoff scene the same real map is stacked twice
(January-framed layer under the July-framed layer) and the two layers slide apart; a dashed
measuring line across the gap shows the roughly 1,110-mile shift between the two centres.

## Data rules

- `fixtures.ts` holds the two sample sets from the brief unchanged. Nothing reads real history storage.
- `derive.ts`, `model.ts`, and `forecasterType.ts` only sum counts, find maxima, and measure
  distances between recorded values. There are no averages, hit rates, or scores.
- A missing value stays `null` or `0` as recorded, never zero-filled: sparse data has no hazard
  mix, no focus centres, and no best graded day. `scenes.ts` drops the journey, shift, hazard, and
  graded scenes when their input is missing (sparse plays 6 scenes instead of 10).
- Convective season uses March to June as a labelled placeholder window (`CONVECTIVE_WINDOW_MONTHS`).
- Focus dots are coarse monthly centres, not forecast outlines and not location names.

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
| `YearInForecastingPage.tsx`, `urlSettings.ts`, `YearExperienceView.tsx` | Route state, query-string switches, and the stage view composition |
| `ChromeBar.tsx`, `SceneFooter.tsx`, `SceneStage.tsx`, `sceneView.ts` | Chrome, scene navigation, scene picker, and map-mode/frame mapping |
| `keyboardNavigation.ts`, `gestureMath.ts`, `useSceneGestures.ts`, `useSceneKeyboard.ts`, `useJourneyState.ts`, `useExperienceAssets.ts` | One-step navigation, journey playback state, and asset loading |
| `MapWorld.tsx`, `mapCamera.ts`, `trailDom.ts`, `MapTile.tsx`, `mapProjection.ts` | Continuous SVG map, camera math, trail DOM writes, split-scene tiles, Albers projection, vendored geodata loading |
| `InfoScenes.tsx`, `GuessScenes.tsx`, `MapScenes.tsx`, `CardScene.tsx` | Scene views |
| `shareCard.ts`, `shareCardModel.ts`, `shareCardPaint.ts`, `shareCardTile.ts`, `shareCardBlocks.ts` | Canvas share card (story 1080x1920, post 1080x1350), layout blocks, and synchronous PNG export |
| `copy.ts`, `copyTypes.ts`, `copyNarrative.ts`, `copyRecap.ts`, `copyFeedback.ts` | Both voices, every number derived from the fixture |
| `fixtures.ts`, `derive.ts`, `forecasterType.ts`, `model.ts`, `scenes.ts`, `format.ts` | Pure data layer |
| `ReviewPanel.tsx`, `ReviewPanelParts.tsx`, `brand.ts`, `fonts.ts`, `sceneHooks.ts`, `yearInForecasting.css` | Review drawer, mark and palette, font loading, motion hooks, styles |

## Constraints and bundle impact

- No new dependencies. Map boundaries come from the vendored files in `public/geodata` through
  `GEO_BOUNDARY_SOURCES`; fonts are the two packages already in devDependencies.
- Lazy feature chunk: about 88 kB JS (28 kB gzip) plus about 41 kB CSS (8.4 kB gzip). Fonts add
  about 72 kB of woff2 (Bricolage Grotesque 41 kB, IBM Plex Mono 400/600 15 kB each), loaded only
  on this route. The JS chunk is over the repo's remaining total-JS budget headroom on a local
  build; see the draft PR for the budget note.
- The SVG map and the share card share the same projection and boundary paths.
- Reduced motion (system or `?motion=reduce`) snaps the camera, skips the journey playback, shows
  the split layers already separated, and reveals bars without transitions. Export draws from the
  current model, never from an animation.
