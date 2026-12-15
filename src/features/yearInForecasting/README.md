# Year in Forecasting prototype, builder A round 2

Route `/year-in-forecasting`, behind the dev-only `yearInForecasting` flag
(local target only). Fixture data only, in `fixture.ts`. Real history wiring
belongs to another thread.

Open it at `/year-in-forecasting`, with `?voice=playful` for the playful copy
and `?data=sparse` for the sparse fixture.

## The SHIFT design

SHIFT is a fault slip through sediment layers, printed like a poster.

The wordmark is hand-built, not a font setting. Each letter is drawn on a
5 by 7 block grid in `ShiftWordmark.tsx`. The grid is cut into three
horizontal strata bands. The middle band slips one way, the outer bands
slip the other, and a rust layer sits behind the ink layer shifted a few
units further, like a second print run that landed out of register. The
same grid drives the SVG wordmark in the scenes and the canvas wordmark on
the share card, so it is one design in both places.

Colour comes from the geology, not from the app theme. Bone paper, warm
ink, oxide rust, moss, and sand. No scene uses a blue wash. The real maps
are the exception that proves the rule: the scene map is the app's own
OpenFreeMap basemap warmed with a sepia filter, and the card map is a real
Esri tile mosaic warmed the same way, so both sit inside the print palette
instead of fighting it.

Every scene is full-bleed with its own composition. No centred panel, no
rounded cards. The fault band, a rust strip with ink ticks, sits in empty
space between blocks, on the cover and on the card. Nothing typeset ever
crosses it. Stat numbers and body copy stay whole.

The brand mark in the header is the app's own `BrandSection` from
`src/components/Layout/NavbarSections.tsx`, the lucide `Cloud` in its
rounded square, recoloured to rust on ink so it belongs to this theme. The
canvas card draws the same lucide cloud path in the same square. Nothing
here uses the thundercloud personal logo.

## References

Researched before designing round 2. Ideas borrowed, layouts and branding
left behind.

**Spotify Wrapped.** Borrowed: flat full-bleed colour fields per scene
instead of one gradient everywhere, oversized type treated as form (the
giant numerals on the volume scene, the giant grade on the best-day scene),
teasing data before it lands, and small segmented progress with a scene
counter. Left behind: duotone gradients, percentile comparisons (GFC
records no peer data, and the brief forbids inventing any), and the WebGL
text pipeline.

**Strava Year in Sport.** Borrowed: the totals share card as the beloved
asset worth designing hardest, and the real route map as a hero visual
woven into the poster rather than a chart beside it. Our card map is a real
tile mosaic with the year's focus centres joined in order. The layered,
tactile scrapbook feel maps to our misregistered strata print. Left
behind: Strava's orange field, athlete photos and UGC, flyover video, and
the Rive runtime.

**Duolingo Year in Review.** Borrowed: the parting-doors finale, which
becomes the fault slipping open at the title reveal, and the learner-style
title as the share climax. Duolingo's own postmortem says the personality
title, not the raw stats, is what people share. Left behind: the mascot,
chapter colours per subject, leaderboard reactions, and swipe-only
navigation. GFC here is a desktop tool first, so buttons, arrow keys, and
wheel scroll stay.

**Apple Music Replay.** Borrowed: highlight-reel pacing where each scene
earns its place, derived share layouts per format scored as their own
compositions rather than crops of one another (story and post are laid out
separately), and copy that frames a moment instead of stacking stat
novelty. Left behind: the glass carousel, artist imagery we do not have,
and the all-time dashboard.

## Forecaster title rules

In `derive.ts`, in the order they apply:

1. Fewer than 5 forecasts reads "First Plate". A sample that small claims
   no habit and no skill.
2. One hazard at 40% or more of the mix names the title. Otherwise
   "Mixed-Hazard Plate".
3. Forecasts in 10 or more months earn a "Full-Year" prefix.
4. Monthly focus centres spanning 8 degrees of latitude or more add
   "Northbound" when the northernmost centre comes after the southernmost,
   or "Southbound" for the reverse.

The dense fixture resolves to "Full-Year Hail Plate, Northbound". Grades
never feed the title, and a missing grade is never treated as zero.

## Files

- `fixture.ts` sample data from the prototype brief (dense and sparse).
- `derive.ts` scene list, convective window, focus drift, title rules.
- `copy.ts` both voices. `discussion` writes like a forecast discussion,
  `playful` is friendlier.
- `ShiftWordmark.tsx` the custom SHIFT block lettering, SVG and canvas.
- `ShareCard.tsx` canvas poster at exact export size (story 1080x1920,
  post 1080x1350) with a real Esri tile mosaic. CARTO light tiles were
  tried first and now carry an "API KEY REQUIRED" watermark, which is why
  Esri. Tiles are warmed with a canvas sepia filter toward the palette.
- `FocusMap.tsx` monthly focus centres on the OpenFreeMap basemap the
  other GFC maps use, warm-filtered by CSS in the scene. Points and a
  joining line only, never polygons.
- `YearInForecastingPage.tsx` and its CSS. Eight scenes on dense data,
  five on sparse. Scenes without data drop out instead of showing zeroes.

No new dependencies. OpenLayers and OpenFreeMap already ship with GFC, and
the map chunk loads lazily only when the map scene is reached. The card
mosaic fetches a dozen or so tiles only when the card scene is shown, and
falls back to centres on a plain plate if tiles cannot load.
