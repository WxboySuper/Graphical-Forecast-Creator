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
  ]) assert.ok(page.includes(label));
});
