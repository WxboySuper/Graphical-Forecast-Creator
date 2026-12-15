# Year in forecasting 2026 (SHIFT)

This folder holds the self-contained prototype for Issue #1858 at `/year-in-forecasting`, gated behind the local-only dev flag `yearInForecasting` in [server/flags.json](../../../server/flags.json).

## Theme: SHIFT as slip-plate registration

Every forecast year pairs two things moving relative to each other. Intuition sits next to the recorded log, winter calm sits next to the spring peak, and southern January setups migrate north by July.

Our motif models that movement as **two offset press plates** sliding across a live slip-fault:
- **Opposing surfaces:** Warm archival paper (`#F4EFE6`, `#EAE3D5`, `#F7F4ED`) against deep ink obsidian (`#131417`) and aubergine (`#1D1128`). Each scene picks the surface that fits its story instead of repeating one dark-navy template.
- **Two plate inks:** Pine-teal (`#0F766E` on paper, `#2DD4BF` / `#5EEAD4` on dark) and signal violet (`#6D28D9` on paper, `#C4B5FD` on dark), keeping GFC's Verification hazard inks (`#16A34A` hail, `#2563EB` wind, `#8B5CF6` tornado) strictly on actual hazard breakdowns. Yellow, orange, and red categorical risk colors never appear.
- **Custom SHIFT lettering:** [ShiftWordmark.tsx](./ShiftWordmark.tsx) constructs custom geometric SVG polygons for `S`, `H`, `I`, `F`, `T`, sliced along a horizontal slip-fault at `y = 66` so the upper band shifts right and the lower band shifts left against registration crosshairs. [ShareCardRenderer.ts](./ShareCardRenderer.ts) draws the exact same polygon paths onto the PNG canvas. Stat numbers and body copy stay whole and readable.
- **Real GFC brand mark:** [GfcCloudMark.tsx](./GfcCloudMark.tsx) reuses the lucide `Cloud` icon inside `.app-navbar__brandMark` from `src/components/Layout/NavbarSections.tsx`.

## Design references

Before building round 2, I studied four real recap experiences and chose specific ideas to borrow and leave behind:

1. **Spotify Wrapped.** Borrowed extreme type-as-form scale contrast (oversized numerals anchoring a screen against quiet labels), rhythmic pacing that alternates a pure data drop with an interactive interlude instead of repeating one dashboard layout, and a condensed lockup for the 1080x1920 share card. Left behind neon-gradient washes, audio metaphors, and floating card stacks.
2. **Strava Year in Sport.** Borrowed the single-focus editorial spread where each screen tells one clear story rather than packing multi-widget boxes, plus grounded natural inks (stone, obsidian, pine) that feel archival instead of generic tech blue. Left behind rarity and percentile tiers ("Rare", "Legendary"), because GFC recaps never claim skill or rank users.
3. **Duolingo Year in Review.** Borrowed color chaptering across scenes so advancing feels like turning pages, an interactive guess-before-reveal prompt to break passive scrolling, and a slim top story rail. Left behind mascot reaction cartoons and share-reward prompts.
4. **Letterboxd Year in Review.** Borrowed warm paper-and-ink clarity, unadorned monthly histograms with direct labels, and honest un-inflated counts. Left behind dense multi-column web scroll tables.

## Forecaster type rules

[titleRules.ts](./titleRules.ts) evaluates 7 ordered rules using only allowed metrics (volume, cadence, monthly distribution, hazard mix, and coarse centre span). It never infers skill or hit rates:

1. `small-sample` -> **Early-Season Observer**: fewer than 5 forecasts logged.
2. `multi-day-tracker` -> **Multi-Day Tracker**: longest streak is 10 days or more.
3. `cross-latitude` -> **Cross-Latitude Forecaster**: at least 20 forecasts and monthly focus span covers 10 degrees or more north to south.
4. `spring-peak` -> **Spring-Peak Forecaster**: at least 15 forecasts and 55% or more fall in March through June.
5. `single-hazard` -> **Hail / Wind / Tornado-Focused Forecaster**: at least 15 forecasts and one hazard accounts for 50% or more.
6. `three-hazard` -> **Three-Hazard Generalist**: at least 15 forecasts and all three hazards sit within 20 percentage points of each other.
7. `steady-cycle` -> **Steady-Cycle Forecaster**: fallback when none of the specialized patterns above apply.

## Data guardrails and voices

- **Fixtures:** [fixtures.ts](./fixtures.ts) provides the exact dense (48 forecasts, 96 days, 6d streak, 18 graded, May 19 A- hail, 12 monthly centres) and sparse (`?data=sparse`, 3 forecasts in Mar and May, 0 graded) datasets. Missing data drops its scene cleanly (`selectVisibleScenes`). Small samples suppress averages.
- **Voices:** [voiceCopy.ts](./voiceCopy.ts) implements both `discussion` (`?voice=discussion`) and `playful` (`?voice=playful`), with plain-spoken geography labels instead of raw degree-span jargon.
- **Map:** [geoMap.ts](./geoMap.ts) projects vendored `/geodata` state, country, and Great Lakes boundaries using CONUS Albers Equal-Area Conic onto a bright high-contrast cartographic atlas canvas.
- **Export:** [ShareCardRenderer.ts](./ShareCardRenderer.ts) renders Story (`1080x1920`) and Post (`1080x1350`) PNG cards immediately without waiting for animations, stamped with `gfcweather.com`.
