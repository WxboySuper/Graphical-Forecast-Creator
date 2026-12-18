# Year in Forecasting data

This folder turns the user's account-scoped local forecast ledger and Forecast Grade cards into the `YearInForecastingData` contract used by the report UI. `buildYearData` is pure. `useYearInForecastingData` owns the auth boundary and local storage reads. The recap page reads it through `useYearRecapData`, which defaults to the current calendar year in production and keeps development-only sample fixtures separate.

Only ledger dates, day slots, coarse hazard centres, and recorded grade card fields feed the report. Keep unknown measures null and keep raw geometry, revision counts, and inferred performance claims out of this layer.
