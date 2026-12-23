import { createInitialWinterForecast, type WinterForecast } from '../types/winter';
import {
  buildCloudLoadValidators,
  buildCloudSessionPayload,
  classifyForecastWorkspacePayload,
} from './forecastWorkspacePersistence';
import {
  deserializeForecastWorkspace,
  deserializeWinterWorkspace,
  serializeWinterWorkspace,
} from './forecastWorkspacePersistenceAdapter';
import { createForecastWorkspaceSave } from './forecastWorkspaceEnvelope';
import type { GFCForecastSaveData } from '../types/outlooks';

/** A Winter forecast with one of each entry, built the way the editor saves one. */
const winterForecast = (): WinterForecast => ({
  ...createInitialWinterForecast(),
  title: 'Ice storm',
  discussion: 'Freezing rain through Tuesday.',
  windows: [{ id: 'w1', name: 'Tuesday', kind: 'event', startsAt: '2026-12-22T12:00:00.000Z', endsAt: '2026-12-22T20:00:00.000Z' }],
  timeline: [{ id: 't1', windowId: 'w1', at: '2026-12-22T12:00:00.000Z', title: 'Freezing rain starts' }],
});

const legacySeverePayload = (): GFCForecastSaveData => ({
  version: '1.0.0',
  type: 'forecast-cycle',
  timestamp: '2026-09-08T00:00:00.000Z',
  forecastCycle: { days: {}, currentDay: 1, cycleDate: '2026-09-08' },
  mapView: { center: [-98, 39], zoom: 4 },
});

describe('Winter cloud payload', () => {
  test('serializes a Winter forecast into its own envelope with the Winter owner', () => {
    const forecast = winterForecast();
    expect(serializeWinterWorkspace(forecast)).toEqual({
      schemaVersion: 1,
      workspaceId: 'winter',
      forecast,
    });
  });

  test('classifies a Winter envelope as a tagged Winter payload, not Severe', () => {
    const envelope = serializeWinterWorkspace(winterForecast());
    expect(classifyForecastWorkspacePayload(envelope)).toEqual({
      ok: true,
      workspaceId: 'winter',
      payload: envelope,
      legacy: false,
    });
  });

  test('rejects a Winter envelope that breaks the Winter schema instead of guessing', () => {
    const envelope = serializeWinterWorkspace(winterForecast());
    const broken = { ...envelope, forecast: { ...envelope.forecast, amountUnit: 'feet' } };
    expect(classifyForecastWorkspacePayload(broken)).toEqual({ ok: false, reason: 'invalid' });
    expect(() => buildCloudSessionPayload('winter', broken)).toThrow(/incomplete or invalid/);
  });

  test('hands a Winter envelope to a Winter session unchanged', () => {
    const envelope = serializeWinterWorkspace(winterForecast());
    expect(buildCloudSessionPayload('winter', envelope)).toBe(envelope);
  });

  test('refuses to open a Winter envelope in any other workspace', () => {
    const envelope = serializeWinterWorkspace(winterForecast());
    expect(() => buildCloudSessionPayload('severe', envelope)).toThrow(/different forecast workspace/);
    expect(() => buildCloudSessionPayload('custom', envelope)).toThrow(/different forecast workspace/);
  });

  test('keeps Winter forecast data out of the Severe load path', () => {
    const envelope = serializeWinterWorkspace(winterForecast());
    expect(() => deserializeForecastWorkspace(envelope, buildCloudLoadValidators('severe')))
      .toThrow(/Winter workspace/);
  });

  test('opens a Winter envelope back into the Winter forecast', () => {
    const forecast = winterForecast();
    expect(deserializeWinterWorkspace(serializeWinterWorkspace(forecast))).toEqual(forecast);
  });

  test('opens a Winter save written before titles existed with an empty title', () => {
    const { title: _title, ...untitled } = winterForecast();
    const envelope = { schemaVersion: 1, workspaceId: 'winter', forecast: untitled };
    expect(deserializeWinterWorkspace(envelope).title).toBe('');
  });

  test('refuses to open Severe, Custom, or untagged payloads as Winter', () => {
    expect(() => deserializeWinterWorkspace(legacySeverePayload())).toThrow(/different forecast workspace/);
    expect(() => deserializeWinterWorkspace(createForecastWorkspaceSave('severe', legacySeverePayload())))
      .toThrow(/different forecast workspace/);
  });

  test('an untagged Severe save still cannot be handed to Winter', () => {
    expect(() => buildCloudSessionPayload('winter', legacySeverePayload())).toThrow(/cannot be verified/);
  });
});
