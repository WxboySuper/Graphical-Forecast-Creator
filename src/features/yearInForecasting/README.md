# Year in Forecasting prototype

This feature is a local-only, fixture-backed 2026 recap. The route is registered through `buildFeatureGatedRoutes.tsx` and stays hidden outside the local build target while `yearInForecasting` is a dev flag.

## Prototype data

`fixtures.ts` contains the agreed dense and sparse samples. This prototype does not read forecast history or verification storage. It omits hazard and grade scenes when those records are absent. The sparse fixture also omits monthly focus centers, so its map scene is dropped.

The map uses the app's existing `public/geodata/us-states.json` boundary file. Each plotted circle is a supplied coarse forecast-area center. The line connects those centers only; it does not reconstruct forecast polygons or name events or regions.

## Forecaster title rules

- Fewer than 12 forecasts: **The early observer**, based on the forecast count only.
- At least 12 forecasts and one hazard at 40% or higher: **The [hazard] watcher**, based on the leading share.
- At least 12 forecasts and no hazard at 40%: **The all-hazards observer**.

These labels describe activity or hazard mix. They do not infer accuracy or skill. Graded results appear only in their separate verification scene.

## Voice and controls

The URL supports `?voice=discussion`, `?voice=playful`, and `?data=sparse`. The review toggle adds `?review=1`. Scrolling, swiping, arrow keys, the bottom controls, and the skip link move through scenes. The export buttons create 1080 × 1920 story and 1080 × 1350 post PNG files. `html2canvas` is already used elsewhere in GFC and is loaded dynamically here.

