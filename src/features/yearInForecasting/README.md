# Year in Forecasting prototype

Builder A prototype for issue #1858. Route `/year-in-forecasting`, behind the
dev-only `yearInForecasting` flag (local target only). Fixture data only, in
`fixture.ts`. Real history wiring belongs to another thread.

Open it at `/year-in-forecasting`, with `?voice=playful` for the playful copy
and `?data=sparse` for the sparse fixture.

Files:

- `fixture.ts` sample data from the prototype brief (dense and sparse).
- `derive.ts` scene list, convective window, focus drift, and the forecaster
  title rules. The rules are written out in the `pickForecasterTitle` comment.
- `copy.ts` both voices. `discussion` writes like a forecast discussion,
  `playful` is friendlier.
- `ShareCard.tsx` canvas-drawn share card at exact export size (story
  1080x1920, post 1080x1350). Drawing on canvas keeps the PNG independent of
  any running animation.
- `FocusMap.tsx` monthly focus centres on the OpenFreeMap basemap the other
  GFC maps use. Points and a joining line only, never polygons.
- `YearInForecastingPage.tsx` and its CSS. The SHIFT concept: two plates
  joined along a fault seam part to reveal each scene, then close again for
  the next one.

No new dependencies. OpenLayers and the OpenFreeMap helpers already ship with
GFC, and the map chunk loads lazily only when the map scene is reached.
