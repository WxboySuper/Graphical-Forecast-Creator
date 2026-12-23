# Workflow analytics event dictionary

Opt-in product events use `trackEvent` exported from [`src/lib/telemetry/index.ts`](../src/lib/telemetry/index.ts). The client accepts only the shared event allowlist in [`events.ts`](../src/lib/telemetry/events.ts) and optional short, validated details. It sends nothing until consent is `granted`. Tracker errors do not interrupt forecast editing, saving, completion, export, or rollover.

## Events

The product event names are `page_view`, `forecast_created`, `first_shape_drawn`, `forecast_exported`, `forecast_shared`, `forecast_saved_cloud`, `mesoscale_layer_opened`, `mesoscale_workspace_opened`, `verification_used`, `map_layer_changed`, `premium_feature_used`, `error_shown`, `autosave_conflict_shown`, `autosave_conflict_resolved`, `year_in_forecasting_opened`, `year_in_forecasting_last_scene_reached`, `year_in_forecasting_guess`, `year_in_forecasting_voice_switched`, and `year_in_forecasting_card_downloaded`. `forecast_created` means a new cycle started. `forecast_shared` remains allowlisted but unused. `autosave_conflict_shown` fires when another tab changes the saved Severe forecast and this tab's autosave pauses; its detail is `severe`. `autosave_conflict_resolved` fires when the user picks a version, with detail `severe:load_other` or `severe:keep_this`. Year in Forecasting events use names only: `year_in_forecasting_guess` uses `month-guess`, `month-skip`, or `hazard-guess`; `year_in_forecasting_voice_switched` uses `playful` or `discussion`; `year_in_forecasting_card_downloaded` uses `story` or `post`. They never include the chosen month or hazard, forecast content, or account identity.

## Dimensions

`detail`, when present, is limited to a short page, layer, feature, or error type name. Coordinates, geometry, discussions, labels, filenames, images, package contents, map/layer state, raw errors, identity, and arbitrary metadata are prohibited.

The client also sends `/v1/visit` without consent and `/v1/active` after sign-in. These are separate counters from opt-in product events. See [telemetry operations](./operations/telemetry.md) for the data and endpoint contract.
