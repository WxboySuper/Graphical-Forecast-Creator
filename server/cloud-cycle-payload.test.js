'use strict';

/**
 * Cloud-cycle payload union: legacy Severe passes unchanged, Winter envelopes
 * must match their metadata and the Winter schema, and Winter fails closed
 * when its flag is off.
 */

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { isValidCloudCyclePayload } = require('./cloud-cycle-payload');

const legacySeverePayload = {
  version: '1.0.0',
  type: 'forecast-cycle',
  timestamp: '2026-09-08T00:00:00.000Z',
  forecastCycle: { days: {}, currentDay: 1, cycleDate: '2026-09-08' },
  mapView: { center: [-98, 39], zoom: 4 },
};

const ring = [[-100, 40], [-99, 40], [-99, 41], [-100, 41], [-100, 40]];

const winterForecast = () => ({
  title: 'Winter storm outlook',
  discussion: 'Heavy snow likely across the ridge.',
  amountUnit: 'inches',
  windows: [{ id: 'w1', name: 'Monday', kind: 'event', startsAt: '2026-12-21T06:00:00.000Z', endsAt: '2026-12-21T18:00:00.000Z' }],
  layers: [{
    id: 'l1',
    windowId: 'w1',
    name: 'Snow',
    precipitationType: 'snow',
    displayMode: 'categorical',
    categories: [{ id: 'c1', label: 'Light', color: '#3366cc', minAmount: 1, maxAmount: null }],
    thresholds: [50],
    visible: true,
  }],
  areas: [{
    id: 'a1',
    layerId: 'l1',
    windowId: 'w1',
    categoryId: 'c1',
    threshold: null,
    geometry: { type: 'Polygon', coordinates: [ring] },
    createdAt: '2026-12-21T01:00:00.000Z',
    updatedAt: '2026-12-21T01:00:00.000Z',
  }],
  timeline: [{ id: 't1', windowId: 'w1', at: '2026-12-21T06:00:00.000Z', title: 'Snow starts', detail: 'Light at first' }],
});

const winterEnvelope = (overrides = {}) => ({ schemaVersion: 1, workspaceId: 'winter', forecast: winterForecast(), ...overrides });

const check = (payload, metadata, winterEnabled = true) => isValidCloudCyclePayload({
  payloadJson: JSON.stringify(payload),
  metadata,
  winterEnabled,
});

describe('cloud payload union on the server', () => {
  describe('legacy Severe and Custom payloads', () => {
    it('accepts an untagged Severe save with no metadata workspaceId', () => {
      assert.equal(check(legacySeverePayload, {}), true);
    });

    it('accepts an untagged Severe save with metadata workspaceId severe', () => {
      assert.equal(check(legacySeverePayload, { workspaceId: 'severe' }), true);
    });

    it('accepts a Severe envelope with and without matching metadata', () => {
      const envelope = { schemaVersion: 1, workspaceId: 'severe', forecast: legacySeverePayload };
      assert.equal(check(envelope, { workspaceId: 'severe' }), true);
      assert.equal(check(envelope, {}), true);
    });

    it('rejects a Severe envelope whose metadata names another workspace', () => {
      const envelope = { schemaVersion: 1, workspaceId: 'severe', forecast: legacySeverePayload };
      assert.equal(check(envelope, { workspaceId: 'custom' }), false);
    });

    it('rejects an untagged payload whose metadata claims Winter', () => {
      assert.equal(check(legacySeverePayload, { workspaceId: 'winter' }), false);
    });

    it('rejects payloads that are not JSON objects', () => {
      assert.equal(isValidCloudCyclePayload({ payloadJson: 'not json', metadata: {} }), false);
      assert.equal(isValidCloudCyclePayload({ payloadJson: '[1,2]', metadata: {} }), false);
      assert.equal(isValidCloudCyclePayload({ payloadJson: 'null', metadata: {} }), false);
    });

    it('rejects an unknown payload owner instead of treating it as legacy', () => {
      const envelope = { schemaVersion: 1, workspaceId: 'bogus', forecast: legacySeverePayload };
      assert.equal(check(envelope, {}), false);
      assert.equal(check({ schemaVersion: 1, workspaceId: 42, forecast: legacySeverePayload }, {}), false);
    });
  });

  describe('Winter envelopes', () => {
    it('accepts a valid Winter envelope when metadata names winter and the flag is on', () => {
      assert.equal(check(winterEnvelope(), { workspaceId: 'winter' }), true);
    });

    it('fails closed when the winterWorkspace flag is off for this target', () => {
      assert.equal(check(winterEnvelope(), { workspaceId: 'winter' }, false), false);
    });

    it('requires metadata workspaceId to match the payload', () => {
      assert.equal(check(winterEnvelope(), {}), false);
      assert.equal(check(winterEnvelope(), { workspaceId: 'severe' }), false);
    });

    it('accepts a Winter forecast with no title, as saves from before titles existed', () => {
      const { title, ...withoutTitle } = winterForecast();
      assert.equal(title, 'Winter storm outlook');
      assert.equal(check(winterEnvelope({ forecast: withoutTitle }), { workspaceId: 'winter' }), true);
    });

    it('accepts an empty forecast with a 50,000 character discussion', () => {
      const forecast = {
        discussion: 'x'.repeat(50000),
        amountUnit: 'centimeters',
        windows: [],
        layers: [],
        areas: [],
        timeline: [],
      };
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), true);
    });

    it('accepts a MultiPolygon area and open category bounds', () => {
      const forecast = winterForecast();
      forecast.areas[0].geometry = { type: 'MultiPolygon', coordinates: [[ring], [ring]] };
      forecast.layers[0].categories[0].minAmount = null;
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), true);
    });

    it('rejects an envelope with extra top-level fields', () => {
      assert.equal(check(winterEnvelope({ extra: true }), { workspaceId: 'winter' }), false);
    });

    it('rejects a wrong schema version', () => {
      assert.equal(check(winterEnvelope({ schemaVersion: 2 }), { workspaceId: 'winter' }), false);
    });

    it('rejects a Severe-shaped forecast inside a Winter envelope', () => {
      assert.equal(check(winterEnvelope({ forecast: legacySeverePayload }), { workspaceId: 'winter' }), false);
    });

    it('rejects an unsupported amount unit', () => {
      const forecast = { ...winterForecast(), amountUnit: 'feet' };
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), false);
    });

    it('rejects a title over 120 characters', () => {
      const forecast = { ...winterForecast(), title: 'x'.repeat(121) };
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), false);
    });

    it('rejects a discussion over 50,000 characters', () => {
      const forecast = { ...winterForecast(), discussion: 'x'.repeat(50001) };
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), false);
    });

    it('rejects an unclosed area ring', () => {
      const forecast = winterForecast();
      forecast.areas[0].geometry.coordinates = [ring.slice(0, 4)];
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), false);
    });

    it('rejects an area whose longitude is out of range', () => {
      const forecast = winterForecast();
      forecast.areas[0].geometry.coordinates = [[[200, 40], [201, 40], [201, 41], [200, 40]]];
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), false);
    });

    it('rejects a window that ends before it starts', () => {
      const forecast = winterForecast();
      forecast.windows[0].startsAt = '2026-12-22T00:00:00.000Z';
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), false);
    });

    it('rejects a timestamp that is not an ISO date-time', () => {
      const forecast = winterForecast();
      forecast.timeline[0].at = 'Monday 6 AM';
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), false);
    });

    it('rejects a category color that is not #rrggbb', () => {
      const forecast = winterForecast();
      forecast.layers[0].categories[0].color = 'blue';
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), false);
    });

    it('rejects duplicate layer ids', () => {
      const forecast = winterForecast();
      forecast.layers.push({ ...forecast.layers[0] });
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), false);
    });

    it('rejects an unknown key on a timeline entry', () => {
      const forecast = winterForecast();
      forecast.timeline[0].owner = 'someone';
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), false);
    });

    it('does not reject a stale window link, which editors clean up', () => {
      const forecast = winterForecast();
      forecast.areas[0].windowId = 'missing-window';
      forecast.timeline[0].windowId = 'missing-window';
      assert.equal(check(winterEnvelope({ forecast }), { workspaceId: 'winter' }), true);
    });
  });
});
