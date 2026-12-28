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

test('the usage dashboard shows a desktop card and labels desktop launches and platforms', () => {
  const page = renderUsagePage('abcdefghijklmnop');
  assert.ok(page.includes('<h2>Desktop app</h2>'));
  assert.ok(page.includes('id="platforms"'));
  assert.ok(page.includes("desktop_launch:'Desktop app launched'"));
  assert.ok(page.includes("'desktop-windows':'Desktop (Windows)'"));
  assert.ok(page.includes("r.platform||'web'"));
});
