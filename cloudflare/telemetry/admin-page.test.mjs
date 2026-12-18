import assert from 'node:assert/strict';
import test from 'node:test';
import { renderUsagePage } from './admin-page.mjs';

test('dashboard labels cycle creation and newly tracked events', () => {
  const page = renderUsagePage('abcdefghijklmnop');
  for (const label of [
    "forecast_created:'New cycle started'",
    "first_shape_drawn:'First shape drawn'",
    "mesoscale_workspace_opened:'Mesoscale workspace opened'",
    "winter_workspace_opened:'Winter workspace opened'",
    "winter_window_created:'Winter window created'",
    "winter_area_drawn:'Winter area drawn'",
    "winter_exported:'Winter export'",
    "winter_sample_loaded:'Winter sample loaded'",
    "winter_layout_used:'Winter layout used'",
    "year_in_forecasting_opened:'Year in Forecasting opened'",
    "year_in_forecasting_last_scene_reached:'Year in Forecasting last scene reached'",
    "year_in_forecasting_guess:'Year in Forecasting guess'",
    "year_in_forecasting_voice_switched:'Year in Forecasting voice switched'",
    "year_in_forecasting_card_downloaded:'Year in Forecasting card downloaded'",
  ]) assert.ok(page.includes(label));
});
