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
    "winter_window_updated:'Winter window edited'",
    "winter_window_deleted:'Winter window deleted'",
    "winter_timeline_updated:'Winter timeline entry edited'",
    "winter_timeline_deleted:'Winter timeline entry deleted'",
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

test('the usage dashboard shows a desktop card and labels desktop launches and platforms', () => {
  const page = renderUsagePage('abcdefghijklmnop');
  assert.ok(page.includes('<h2>Desktop app</h2>'));
  assert.ok(page.includes('id="platforms"'));
  assert.ok(page.includes("desktop_launch:'Desktop app launched'"));
  assert.ok(page.includes("'desktop-windows':'Desktop (Windows)'"));
  assert.ok(page.includes("r.platform||'web'"));
});
