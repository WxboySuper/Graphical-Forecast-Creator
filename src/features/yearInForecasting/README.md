# Year in Forecasting (prototype, round 2)

A Wrapped-style recap of a user's forecasting year. Route `/year-in-forecasting`, gated by the dev flag `yearInForecasting` (local only, see `server/flags.json` and [feature-exposure](../../../docs/agents/feature-exposure.md)).

## The SHIFT idea

**Two printed plates that do not line up.** A misregistered press run shows a cobalt plate and a mint plate sitting slightly off each other. The gap between them is the shift. The SHIFT wordmark is drawn as two halves, SHI and FT, cut on a fault. As the cover lands the halves slide apart, and every scene reuses the same move: a figure printed in cobalt with a mint plate offset behind it, or a map where the focus trail separates from its January start.

The palette comes from that idea, so it would look wrong on another year's recap: warm paper and ink, with cobalt and mint as the two plates. Blue is one plate, not the whole screen. Scenes alternate paper, cobalt, mint and ink as full-bleed fields.

## Files

| File | Owns |
|------|------|
| `yearData.ts` | Data contract and the dense and sparse fixtures (`?data=sparse`). Only fields GFC records. |
| `yearStats.ts` | Pure rules: sample-size gate, convective-season share, forecaster title, scene availability, focus movement. |
| `copy.ts` | Both voices (`?voice=discussion` and `?voice=playful`). Numbers are passed in, never typed. |
| `ShiftWord.tsx` | The custom SHIFT lettering: straight-stroke letterforms built in SVG, on two offset plates, with the fault between SHI and FT. |
| `BrandMark.tsx` | The app's own cloud mark (lucide `Cloud` in the rounded square from `BrandSection`). Reused, not redrawn. |
| `scenes.tsx` | Scene components. Each has its own composition and teases, then lands. `final` skips motion. |
| `UsStatesMap.tsx` | SVG map from the vendored Census state outlines (`/geodata/us-states.json`). Also exports the projection and `loadStatePaths`, which the share card reuses. |
| `ShareCard.tsx`, `exportShareCard.ts` | Story (1080x1920) and post (1080x1350) cards, exported to PNG with html2canvas. |
| `useMotion.ts` | Reduced-motion aware hooks. Export never reads these. |
| `YearInForecastingExperience.tsx` | The deck: arrows, wheel, swipe, tap, skip, dots, and `?review=1` (every scene at rest). |
| `YearInForecasting.css` | Palette, scene compositions, the card, and the phone layout. |

## Research: what I borrowed

| Reference | What I borrowed | What I left |
|-----------|-----------------|-------------|
| [Spotify Wrapped 2025](https://newsroom.spotify.com/2025-wrapped-user-experience/) | The idea that the recap is a *visual mixtape*: analog texture against digital clarity, with a tension between chaos and clarity. That became the plate tension. The cards carry a few bite-size stats each. | Its gradient and texture system, its artist imagery and its share-card layouts. |
| [Strava Year in Sport](https://9to5mac.com/2026/12/11/strava-revamps-its-annual-fitness-recap-with-new-insights-collectible-cards-more/) | The recap as a sequence of short, animated graphics, one idea per screen. The reports describe a paced, one-at-a-time reveal, which the scene order follows. | Its collectible-card pack, athlete personas, head-to-head comparisons and paywall. Recaps here stay free, so nothing is gated. |
| [Duolingo Year in Review](https://www.androidauthority.com/duolingo-year-in-review-2025-3621782) and [their share-card write-up](https://blog.duolingo.com/year-in-review-behind-the-scenes) | The share card is the final slide and works like an image: stats condensed onto one poster someone would post. The card must work across sizes and languages, so it uses fixed sizes and short copy. | Their share-reward leaderboard badge. |

Apple Music Replay and Letterboxd were not researched for this round, so nothing is borrowed from them.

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

- No area ever reads as an official risk category. The map uses state outlines and points only; hazard colours are the plates (cobalt, mint, ink), never yellow, orange or red.
- The focus path is coarse centres, not polygons.
- The share card carries no forecast names or locations in text, and no owner or personal logo. Its only mark is the app's cloud mark.
- Export never waits on an animation. The card renders at its final state.
