# Year in Forecasting prototype

This local-only, fixture-backed recap explores **SHIFT 2026** inside GFC. Its route is registered through `buildFeatureGatedRoutes.tsx` and remains hidden outside the local build target while the `yearInForecasting` dev flag is enabled.

## Design direction: fault / registration shift

Two graphic plates pass each other along a horizontal fault: plum is the early-year layer, green is late-year, and warm paper leaves the data easy to read. `ShiftWordmark.tsx` draws the SHIFT letters from custom SVG paths, splits them at the fault, then offsets the lower layer; the break repeats in scene dividers and the share poster. The early/late mean markers begin overlaid on their geographic centers and the slider pulls them apart with connector lines back to each real center. Blue appears only as a secondary geographic mark, not as a page wash.

The brand anchor uses the same Lucide `Cloud` component as `BrandSection` in the app navbar, inside its rounded `app-navbar__brandMark` square. It deliberately avoids the `brand-lockup.png` thundercloud/W logo.

## Recap research

- [Spotify Wrapped 2025 experience](https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/): borrowed the chapter-like build from one personal data story to another, the option to revisit moments, and individual share formats. Left its color language, music-specific categories, and artist branding.
- [Strava Year in Sport](https://press.strava.com/zi/articles/strava-mid-year-data-shows-athletes-are-tracking-toward-2025-goals): borrowed the emphasis on a person’s activity pattern and milestones over a year. Left social leaderboards, competition, and training metrics GFC does not collect.
- [Duolingo Year in Review](https://blog.duolingo.com/2026-year-in-review/): borrowed the framing of a yearly personal learning journey and a small identity payoff after the record. Left the mascot-led voice and lesson progression visuals.

These are pacing and storytelling references, not layout, branding, or asset sources.

## Prototype data

`fixtures.ts` contains the agreed dense and sparse samples. This prototype does not read forecast history or verification storage. It omits hazard and grade scenes when those records are absent. The sparse fixture also omits monthly focus centers, so its map scene is dropped; its poster still includes the real state boundary map without inventing focus points.

Both map views use the app's existing `public/geodata/us-states.json` boundary file. Each plotted circle is a supplied coarse forecast-area center. The line connects those centers only; it does not reconstruct forecast polygons or name events or regions. The SHIFT comparison only offsets the two average markers visually; connector lines preserve their true map locations.

## Forecaster title rules

- Fewer than 12 forecasts: **The early observer**, based on the forecast count only.
- At least 12 forecasts and one hazard at 40% or higher: **The [hazard] watcher**, based on the leading share.
- At least 12 forecasts and no hazard at 40%: **The all-hazards observer**.

These labels describe activity or hazard mix. They do not infer accuracy or skill. Graded results appear only in their separate verification scene.

## Voice, controls, and export

The URL supports `?voice=discussion`, `?voice=playful`, and `?data=sparse`. The review toggle adds `?review=1`. Scrolling, swiping, arrow keys, bottom controls, and the skip link move through scenes. The export buttons create 1080 × 1920 story and 1080 × 1350 post PNG files. `html2canvas` is already used elsewhere in GFC and is loaded dynamically here.
