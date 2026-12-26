# 1. What GFC is

Graphical Forecast Creator (GFC) is a free, open-source web app where people build severe-weather outlooks like the SPC's, write a discussion, watch the weather unfold, then grade themselves. It exists as a hands-on learning tool, so the **core experience is free forever**.

Live: <https://gfcweather.com> · Desktop-first, with some mobile support.

## The four modes

```mermaid
flowchart LR
  F["Forecast<br/>draw the outlooks"] --> D["Discussion<br/>explain your reasoning"]
  D --> M["Monitor<br/>watch radar, satellite,<br/>reports, alerts"]
  M --> V["Verification<br/>grade it against<br/>storm reports"]
  V -.learn, repeat.-> F
```

| Mode | What you do | Main code |
|------|-------------|-----------|
| **Forecast** | Draw/edit/cut polygons for tornado, wind, hail, categorical and Day 4-8 outlooks. Categorical is derived automatically. CIG hatching for significant areas. Days 1-8, named cycles, undo/redo. | `src/pages/ForecastPage.tsx` |
| **Discussion** | Write a text discussion (free-form "DIY" or a guided question flow), preview it, export as `.txt`. | `src/pages/DiscussionPage.tsx` |
| **Monitor** | Radar, satellite, live storm reports, NWS alerts and SPC mesoscale discussions next to your forecast. | `src/pages/MonitorPage.tsx`, `src/monitor/` |
| **Verification** | Compare an outlook with filtered SPC storm reports, plot them on the map, and see hit/miss stats per risk level. GFC reports when filtered reports are unavailable for a date. Isolated from your active cycle. | `src/pages/VerificationPage.tsx` |

There is also an account page (`AccountPage`) for sign-in, billing and cloud cycles.

## Other things you can do

- **Save / load / share**: autosave to the browser every 5 s; export forecast JSON, a map PNG, a ZIP package (JSON + discussion + image), or KMZ.
- **Map styles**: OpenStreetMap (OpenFreeMap vector tiles), Esri satellite, and a flat "weather" style with state outlines.
- **Custom layers and products**: your own categories, colours and hatching on top of the severe layers.
- **Winter workspace**: build snow and ice forecasts with named time windows, snow or ice layers with your own categories, colors, thresholds, and ranges, drawn areas, a timeline, and an inline discussion. Export your work as JSON or as a map image that includes your category legend and the unofficial forecast badge. Available where the `winterWorkspace` flag is on (local, beta, and production).
- **Population estimate (beta)**: rough people/cities inside an outlook, using WorldPop. Informational only.
- **Keyboard shortcuts**: `1`-`8` days, `T`/`W`/`H`/`C` outlooks, `G` add TSTM, `Ctrl/Cmd+S` save, `Ctrl/Cmd+O` or `L` import, and `Ctrl/Cmd+E` export a map image.

## Risk levels at a glance

Probabilities in the tornado/wind/hail layers map to a categorical level. The highest level anywhere in an area wins.

| Level | Name |
|:-:|------|
| 0 | General Thunderstorm (drawn manually) |
| 1 | Marginal |
| 2 | Slight |
| 3 | Enhanced |
| 4 | Moderate |
| 5 | High |

Exact thresholds and examples: [`docs/product/outlook-info.md`](../product/outlook-info.md).

## Free vs premium

```mermaid
flowchart TD
  Q{Does running this feature<br/>cost real money?}
  Q -- "No (core feature)" --> FREE[Free, always]
  Q -- "Yes, e.g. cloud storage" --> PREM[Premium candidate]
```

Hosting on the VPS doesn't count as a feature cost. Premium exists to offset the extra costs (cloud cycle library, saved custom products). Billing runs through Stripe.

## Disclaimer

GFC is educational and creative. It is **not** an official warning source. Use weather.gov for real decisions.
