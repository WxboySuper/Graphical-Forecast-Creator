# Year in Forecasting (prototype)

A Wrapped-style recap of a user's forecasting year. Route `/year-in-forecasting`, gated by the dev flag `yearInForecasting` (local only, see `server/flags.json` and [feature-exposure](../../../docs/agents/feature-exposure.md)).

| File | Owns |
|------|------|
| `yearData.ts` | Data contract and the dense and sparse fixtures (`?data=sparse`). Only fields GFC records. |
| `yearStats.ts` | Pure rules: sample-size gate, convective-season share, forecaster title, scene availability, focus movement. |
| `copy.ts` | Both voices (`?voice=discussion` and `?voice=playful`). Numbers are passed in, never typed. |
| `scenes.tsx` | Scene components. Each teases, then lands. `final` skips motion. |
| `UsStatesMap.tsx` | SVG map from the vendored Census state outlines (`/geodata/us-states.json`). No map dependency. |
| `ShareCard.tsx`, `exportShareCard.ts` | Story (1080x1920) and post (1080x1350) cards, exported to PNG with html2canvas. |
| `useMotion.ts` | Reduced-motion aware hooks. Export never reads these. |
| `YearInForecastingExperience.tsx` | The deck: arrows, wheel, swipe, tap, skip, dots, and `?review=1` (every scene at rest). |

## Title rules

1. Under 10 forecasts: "Early Sketcher". Nothing else is judged.
2. Leading hazard at 40% or more names it (Hail Watcher, Wind Reader, Tornado Tracker). Otherwise "All-Hazards Forecaster".
3. Half or more of forecasts in March to June adds "Convective-season forecaster"; otherwise "Year-round forecaster".

Grades never enter the title, so no title claims skill.

## Sample-size rules

- Under 10 forecasts: counts only, no percentages, averages or scores.
- A scene without data is dropped (hazard mix, graded, or fewer than two focus centres).
- A missing grade is not a zero: report "N forecasts have no grade yet".

## Guardrails

- Map areas are never categorical-risk colours. Hazard colours are blue, violet and indigo.
- The focus path is coarse centres, not polygons.
- The share card carries no forecast names or locations in text.
