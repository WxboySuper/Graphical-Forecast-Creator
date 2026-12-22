import {
  buildCloudLoadValidators,
  buildCloudSessionPayload,
  classifyForecastWorkspacePayload,
  createForecastWorkspaceSave,
} from './forecastWorkspacePersistence';
import { deserializeForecastWorkspace } from './forecastWorkspacePersistenceAdapter';
import type { GFCForecastSaveData } from '../types/outlooks';

/**
 * Cloud payload contract for old Severe saves. Winter adds a new payload
 * branch, and these tests keep the existing Severe shapes loading unchanged.
 */
const legacySevereForecast = (): GFCForecastSaveData => ({
  version: '1.0.0',
  type: 'forecast-cycle',
  timestamp: '2026-09-08T00:00:00.000Z',
  forecastCycle: { days: {}, currentDay: 1, cycleDate: '2026-09-08' },
  mapView: { center: [-98, 39], zoom: 4 },
});

describe('cloud payload contract keeps legacy Severe saves loading', () => {
  test('an untagged Severe cloud save loads as Severe through the production Severe validators', () => {
    const payload = legacySevereForecast();
    const classification = classifyForecastWorkspacePayload(payload, buildCloudLoadValidators('severe'));
    expect(classification).toEqual({ ok: true, workspaceId: 'severe', payload, legacy: true });
  });

  test('an untagged Severe cloud save opens through the adapter as a migrated Severe cycle', () => {
    const opened = deserializeForecastWorkspace(legacySevereForecast(), buildCloudLoadValidators('severe'));
    expect(opened.workspaceId).toBe('severe');
    expect(opened.legacy).toBe(true);
    expect(opened.forecastCycle.cycleDate).toBe('2026-09-08');
  });

  test('a Severe envelope save still loads as Severe and round-trips its owner', () => {
    const envelope = createForecastWorkspaceSave('severe', legacySevereForecast());
    expect(classifyForecastWorkspacePayload(envelope)).toEqual({
      ok: true,
      workspaceId: 'severe',
      payload: envelope,
      legacy: false,
    });
    expect(buildCloudSessionPayload('severe', envelope)).toBe(envelope);
  });

  test('an untagged Severe save still hands off to a Severe session with a new envelope', () => {
    const payload = legacySevereForecast();
    expect(buildCloudSessionPayload('severe', payload, buildCloudLoadValidators('severe'))).toEqual({
      schemaVersion: 1,
      workspaceId: 'severe',
      forecast: payload,
    });
  });

  test('an untagged Severe save cannot be handed off to Winter without a verified owner', () => {
    expect(() => buildCloudSessionPayload('winter', legacySevereForecast())).toThrow(/cannot be verified/);
  });
});
