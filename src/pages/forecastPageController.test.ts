/**
 * Forecast page controller tests. Verify forecast-page actions, prompts, and session coordination.
 */
import { act, renderHook } from '@testing-library/react';
import * as fileUtils from '../utils/fileUtils';
import forecastReducer from '../store/forecastSlice';
import type { DiscussionData } from '../types/outlooks';
import {
  reloadAutoSaveFromOtherTab,
  applyForecastImportResult,
  buildRestoreKey,
  buildRolloverSaveLabel,
  cycleHasDiscussionContent,
  downloadWorkspaceForecastJson,
  formatRolloverDayLabel,
  getDayRolloverPromptState,
  getMismatchedCloudWorkspaceId,
  getForecastImportWorkspaceError,
  hasRestorableCloudSelection,
  hasRolloverForecastData,
  hasUnpublishedDiscussionDrafts,
  hasUnsavedRolloverCandidateSession,
  INVALID_CLOUD_HANDOFF,
  parseStoredCloudMeta,
  parseStoredForecastPayload,
  parseRestorableCycleMetadata,
  parseRestorableMapView,
  runDayRolloverCloudSaveAction,
  runDayRolloverDownloadAction,
  useDayRolloverPrompt,
  useSessionRestore,
} from './forecastPageController';
import { serializeForecastWorkspace } from '../utils/forecastWorkspacePersistenceAdapter';
import { getAutoSaveStorageKey, isAutoSaveConflicted } from '../hooks/useAutoSave';
import { observeAutoSaveStorage, rememberAutoSaveVersion, resetAutoSaveVersionGuard } from '../hooks/autoSaveVersionGuard';
import type { ForecastImportResult } from '../utils/forecastTransfer';

const createForecastCycle = () =>
  forecastReducer(undefined, { type: '@@forecastPageController/test' }).forecastCycle;

describe('forecastPageController', () => {
  test('rejects a transfer owned by another workspace before state mutation', () => {
    const result = { workspaceId: 'custom' } as ForecastImportResult;

    expect(getForecastImportWorkspaceError(result, 'severe')).toContain('custom workspace');
    expect(getForecastImportWorkspaceError({ ...result, workspaceId: 'severe' }, 'severe')).toBeNull();
  });

  test('opens unowned GIS geometry only in Severe and rejects it elsewhere', () => {
    const gis = { workspaceId: null, format: 'kml' } as ForecastImportResult;

    expect(getForecastImportWorkspaceError(gis, 'severe')).toBeNull();
    expect(getForecastImportWorkspaceError(gis, 'custom')).toContain('does not declare');
    expect(getForecastImportWorkspaceError({ ...gis, format: 'kmz' }, 'severe')).toBeNull();
    expect(getForecastImportWorkspaceError({ ...gis, format: 'kmz' }, 'winter')).toContain('does not declare');
  });

  test('rejects unowned native transfers in every workspace, including severe', () => {
    const result = { workspaceId: null, format: 'json' } as ForecastImportResult;

    expect(getForecastImportWorkspaceError(result, 'severe')).toContain('does not declare');
    expect(getForecastImportWorkspaceError(result, 'custom')).toContain('does not declare');
  });

  test('refuses to mutate state when the apply path sees a workspace mismatch', () => {
    const dispatch = jest.fn();
    const mapRef = { current: null } as never;
    const result = { workspaceId: 'custom', forecastCycle: createForecastCycle(), warnings: [], format: 'json' } as ForecastImportResult;

    expect(applyForecastImportResult(result, dispatch, mapRef, 'severe')).toContain('custom workspace');
    expect(dispatch).not.toHaveBeenCalled();
    expect(applyForecastImportResult({ ...result, workspaceId: 'severe' }, dispatch, mapRef, 'severe')).toBeNull();
    expect(dispatch).toHaveBeenCalled();
  });

  test('owns rollover labels, restore metadata parsing, and scope helpers', () => {
    expect(buildRolloverSaveLabel('2026-04-24')).toContain('Apr 24');
    expect(formatRolloverDayLabel('2026-04-24')).toContain('April 24');
    expect(formatRolloverDayLabel('bad-date')).toBe('bad-date');
    expect(parseStoredForecastPayload(null)).toBeNull();
    expect(parseStoredForecastPayload('not-json')).toBeNull();
    expect(parseStoredCloudMeta('{"id":"abc","label":"Cycle"}')).toEqual({
      id: 'abc',
      label: 'Cycle',
    });
    expect(hasRestorableCloudSelection({ id: 'abc', label: 'Cycle' })).toBe(true);
    expect(hasRestorableCloudSelection({ id: 'abc' })).toBe(false);
    expect(buildRestoreKey(null)).toBe('anonymous');
    expect(buildRestoreKey('user-1')).toBe('user-1');
    // Restore keys are workspace-scoped so switching products re-runs restore.
    expect(buildRestoreKey('user-1', 'custom')).toBe('user-1:custom');
    expect(buildRestoreKey(null, 'custom')).toBe('anonymous:custom');
  });

  test('accepts matching envelopes and rejects cross-workspace envelopes', () => {
    const forecast = fileUtils.serializeForecast(createForecastCycle(), {
      center: [0, 0],
      zoom: 4,
    });
    const customPayload = JSON.stringify({
      schemaVersion: 1,
      workspaceId: 'custom',
      forecast,
    });

    expect(parseStoredForecastPayload(customPayload, 'custom')).toEqual(JSON.parse(customPayload));
    expect(parseStoredForecastPayload(customPayload, 'severe')).toBeNull();
    expect(parseStoredForecastPayload(JSON.stringify(forecast), 'custom')).toBeNull();
    expect(parseStoredForecastPayload(JSON.stringify(forecast), 'severe')).toEqual(forecast);
  });

  test('identifies a cloud handoff staged for a different workspace', () => {
    const cycle = createForecastCycle();
    const customStored = JSON.stringify(serializeForecastWorkspace('custom', cycle, { center: [0, 0], zoom: 4 }));
    const severeStored = JSON.stringify(serializeForecastWorkspace('severe', cycle, { center: [0, 0], zoom: 4 }));

    expect(getMismatchedCloudWorkspaceId(customStored, 'custom')).toBeNull();
    expect(getMismatchedCloudWorkspaceId(customStored, 'severe')).toBe('custom');
    expect(getMismatchedCloudWorkspaceId(severeStored, 'custom')).toBe('severe');
    // Absence is not corruption.
    expect(getMismatchedCloudWorkspaceId(null, 'severe')).toBeNull();
    expect(getMismatchedCloudWorkspaceId('', 'severe')).toBeNull();
  });

  test('tags malformed or unknown cloud handoffs as invalid instead of absent', () => {
    // Malformed JSON, unsupported shapes, unknown workspace ids, and known-but-invalid
    // envelopes must all surface as a tagged invalid handoff so callers clear them.
    expect(getMismatchedCloudWorkspaceId('not-json', 'severe')).toBe(INVALID_CLOUD_HANDOFF);
    expect(getMismatchedCloudWorkspaceId(JSON.stringify({ nope: true }), 'severe')).toBe(INVALID_CLOUD_HANDOFF);
    expect(getMismatchedCloudWorkspaceId(
      JSON.stringify({ schemaVersion: 1, workspaceId: 'bogus', forecast: {} }),
      'severe',
    )).toBe(INVALID_CLOUD_HANDOFF);
    expect(getMismatchedCloudWorkspaceId(
      JSON.stringify({ schemaVersion: 1, workspaceId: 'severe', forecast: { nope: true } }),
      'severe',
    )).toBe(INVALID_CLOUD_HANDOFF);
  });

  test('derives rollover candidates and preserves pending prompts', () => {
    const emptyCycle = createForecastCycle();
    const cycleWithDiscussion = {
      ...emptyCycle,
      days: {
        ...emptyCycle.days,
        1: {
          ...emptyCycle.days[1],
          discussion: { mode: 'diy', diyContent: 'A discussion' },
        },
      },
    } as Parameters<typeof cycleHasDiscussionContent>[0];

    expect(hasRolloverForecastData(emptyCycle)).toBe(false);
    expect(cycleHasDiscussionContent(cycleWithDiscussion)).toBe(true);
    expect(hasUnsavedRolloverCandidateSession(cycleWithDiscussion, false)).toBe(true);
    expect(hasUnpublishedDiscussionDrafts({})).toBe(false);
    expect(hasUnpublishedDiscussionDrafts({
      anonymous: { mode: 'diy', diyContent: 'draft' } as DiscussionData,
    })).toBe(true);

    const pendingPrompt = { previousDay: '2026-04-23', currentDay: '2026-04-24' };
    expect(getDayRolloverPromptState({
      restoreComplete: true,
      lastActiveDay: '2026-04-24',
      today: '2026-04-24',
      alreadyPromptedToday: true,
      pendingPrompt,
      promptOpen: false,
      forecastCycle: emptyCycle,
      isSaved: true,
    })).toEqual(pendingPrompt);
  });

  test('resets only after a rollover download succeeds', () => {
    const forecastCycle = createForecastCycle();
    const mapView = { center: [0, 0] as [number, number], zoom: 4 };
    const dispatch = jest.fn();
    const exportSpy = jest.spyOn(fileUtils, 'downloadBlob').mockImplementation(() => undefined);

    expect(runDayRolloverDownloadAction({ forecastCycle, mapView, dispatch, workspaceId: 'severe' })).toBe(true);
    expect(dispatch).toHaveBeenCalledTimes(1);
    const downloadedBlob = exportSpy.mock.calls[0]?.[0] as Blob;
    expect(downloadedBlob).toBeInstanceOf(Blob);

    exportSpy.mockImplementationOnce(() => { throw new Error('download failed'); });
    dispatch.mockClear();
    expect(runDayRolloverDownloadAction({ forecastCycle, mapView, dispatch, workspaceId: 'severe' })).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
    exportSpy.mockRestore();
  });

  test('resets only after a cloud save succeeds', async () => {
    const forecastCycle = createForecastCycle();
    const mapView = { center: [0, 0] as [number, number], zoom: 4 };
    const dispatch = jest.fn();
    const clearCurrent = jest.fn();
    const saveCycle = jest.fn().mockResolvedValue(true);
    expect(await runDayRolloverCloudSaveAction({
      forecastCycle,
      currentMapView: mapView,
      saveCycle,
      clearCurrent,
      dispatch,
      workspaceId: 'severe',
    })).toBe(true);
    expect(clearCurrent).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    // Rollover cloud saves carry the active workspace explicitly.
    expect(saveCycle).toHaveBeenLastCalledWith(
      expect.any(String),
      forecastCycle.cycleDate,
      expect.anything(),
      expect.anything(),
      undefined,
      expect.objectContaining({ saveAsNew: true, workspaceId: 'severe' }),
    );

    saveCycle.mockResolvedValueOnce(false);
    clearCurrent.mockClear();
    dispatch.mockClear();
    expect(await runDayRolloverCloudSaveAction({
      forecastCycle,
      currentMapView: mapView,
      saveCycle,
      clearCurrent,
      dispatch,
      workspaceId: 'custom',
    })).toBe(false);
    expect(saveCycle).toHaveBeenLastCalledWith(
      expect.any(String),
      forecastCycle.cycleDate,
      expect.anything(),
      expect.anything(),
      undefined,
      expect.objectContaining({ saveAsNew: true, workspaceId: 'custom' }),
    );
    expect(clearCurrent).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();

    saveCycle.mockRejectedValueOnce(new Error('boom'));
    clearCurrent.mockClear();
    dispatch.mockClear();
    await expect(runDayRolloverCloudSaveAction({
      forecastCycle,
      currentMapView: mapView,
      saveCycle,
      clearCurrent,
      dispatch,
      workspaceId: 'severe',
    })).resolves.toBe(false);
    expect(clearCurrent).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  test('refuses to relabel an untagged cloud payload and keeps enveloped identity', async () => {
    const { buildCloudSessionPayload } = await import('../utils/forecastWorkspacePersistence');
    const { deserializeForecastWorkspace } = await import('../utils/forecastWorkspacePersistenceAdapter');
    const cycle = createForecastCycle();
    const bare = fileUtils.serializeForecast(cycle, { center: [0, 0], zoom: 4 });

    // An untagged payload only proves Severe ownership, so a Custom record
    // cannot claim it. This mirrors how native import treats an untagged file.
    expect(() => buildCloudSessionPayload('custom', bare)).toThrow(/cannot be verified/);

    const storable = buildCloudSessionPayload('severe', bare) as { workspaceId?: string };
    expect(storable.workspaceId).toBe('severe');
    expect(deserializeForecastWorkspace(storable).workspaceId).toBe('severe');

    const envelope = serializeForecastWorkspace('custom', cycle, { center: [0, 0], zoom: 4 });
    expect(buildCloudSessionPayload('custom', envelope)).toBe(envelope);
  });

  test('persists workspace identity on native JSON downloads', async () => {
    const forecastCycle = createForecastCycle();
    const mapView = { center: [39.8, -98.5] as [number, number], zoom: 4 };
    const seen: string[] = [];
    const OriginalBlob = global.Blob;
    class CapturingBlob extends OriginalBlob {
      constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        super(parts, options);
        if (parts) seen.push(parts.map((part) => (typeof part === 'string' ? part : '')).join(''));
      }
    }
    global.Blob = CapturingBlob as typeof Blob;
    const downloadSpy = jest.spyOn(fileUtils, 'downloadBlob').mockImplementation(() => undefined);

    try {
      downloadWorkspaceForecastJson('custom', forecastCycle, mapView);
      const payload = JSON.parse(seen.join('')) as { workspaceId?: string };
      expect(payload.workspaceId).toBe('custom');
      expect(downloadSpy).toHaveBeenCalledTimes(1);
      expect(downloadSpy.mock.calls[0]?.[1]).toMatch(/gfc-custom-forecast-.*\.json$/);
    } finally {
      global.Blob = OriginalBlob;
      downloadSpy.mockRestore();
    }
  });

  test('keeps Custom ownership on rollover download through useDayRolloverPrompt', () => {
    const forecastCycle = createForecastCycle();
    const currentMapView = { center: [39.8, -98.5] as [number, number], zoom: 4 };
    const seen: string[] = [];
    const OriginalBlob = global.Blob;
    class CapturingBlob extends OriginalBlob {
      constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        super(parts, options);
        if (parts) seen.push(parts.map((part) => (typeof part === 'string' ? part : '')).join(''));
      }
    }
    global.Blob = CapturingBlob as typeof Blob;
    const downloadSpy = jest.spyOn(fileUtils, 'downloadBlob').mockImplementation(() => undefined);
    const dispatch = jest.fn();
    const addToast = jest.fn();
    const clearCurrent = jest.fn();
    const saveCycle = jest.fn();

    try {
      const { result, unmount } = renderHook(() => useDayRolloverPrompt({
        restoreComplete: false,
        restoredSession: false,
        dispatch,
        addToast,
        forecastCycle,
        currentMapView,
        isSaved: false,
        canSaveToCloud: false,
        saveCycle,
        clearCurrent,
        workspaceId: 'custom',
      }));

      act(() => {
        result.current.handleDownloadAndStartNewDay();
      });

      expect(downloadSpy).toHaveBeenCalledTimes(1);
      const payload = JSON.parse(seen.join('')) as { workspaceId?: string };
      expect(payload.workspaceId).toBe('custom');
      expect(dispatch).toHaveBeenCalledTimes(1);
      unmount();
    } finally {
      global.Blob = OriginalBlob;
      downloadSpy.mockRestore();
    }
  });

  test('keeps Severe ownership on rollover download through useDayRolloverPrompt', () => {
    const forecastCycle = createForecastCycle();
    const currentMapView = { center: [0, 0] as [number, number], zoom: 4 };
    const exportSpy = jest.spyOn(fileUtils, 'downloadBlob').mockImplementation(() => undefined);
    const dispatch = jest.fn();

    try {
      const { result, unmount } = renderHook(() => useDayRolloverPrompt({
        restoreComplete: false,
        restoredSession: false,
        dispatch,
        addToast: jest.fn(),
        forecastCycle,
        currentMapView,
        isSaved: false,
        canSaveToCloud: false,
        saveCycle: jest.fn(),
        clearCurrent: jest.fn(),
        workspaceId: 'severe',
      }));

      act(() => {
        result.current.handleDownloadAndStartNewDay();
      });

      expect(exportSpy).toHaveBeenCalledTimes(1);
      const downloadedBlob = exportSpy.mock.calls[0]?.[0] as Blob;
      expect(downloadedBlob).toBeInstanceOf(Blob);
      expect(dispatch).toHaveBeenCalledTimes(1);
      unmount();

      exportSpy.mockClear();
      dispatch.mockClear();
      expect(runDayRolloverDownloadAction({ forecastCycle, mapView: currentMapView, dispatch })).toBe(true);
      expect(dispatch).toHaveBeenCalledTimes(1);
    } finally {
      exportSpy.mockRestore();
    }
  });

  test('accepts only finite, in-bounds map views from untrusted payloads', () => {
    expect(parseRestorableMapView({ center: [39.8, -98.5], zoom: 4 })).toEqual({
      center: [39.8, -98.5],
      zoom: 4,
    });
    expect(parseRestorableMapView({ center: [0, 0], zoom: 0 })).toEqual({ center: [0, 0], zoom: 0 });
    expect(parseRestorableMapView({ center: [-90, 180], zoom: 28 })).not.toBeNull();

    expect(parseRestorableMapView(null)).toBeNull();
    expect(parseRestorableMapView('map')).toBeNull();
    expect(parseRestorableMapView({})).toBeNull();
    expect(parseRestorableMapView({ center: [0], zoom: 4 })).toBeNull();
    expect(parseRestorableMapView({ center: [0, 0, 0], zoom: 4 })).toBeNull();
    expect(parseRestorableMapView({ center: ['0', 0], zoom: 4 })).toBeNull();
    expect(parseRestorableMapView({ center: [Infinity, 0], zoom: 4 })).toBeNull();
    expect(parseRestorableMapView({ center: [0, Number.NaN], zoom: 4 })).toBeNull();
    expect(parseRestorableMapView({ center: [91, 0], zoom: 4 })).toBeNull();
    expect(parseRestorableMapView({ center: [0, 181], zoom: 4 })).toBeNull();
    expect(parseRestorableMapView({ center: [0, 0], zoom: 1e308 })).toBeNull();
    expect(parseRestorableMapView({ center: [0, 0], zoom: -1 })).toBeNull();
  });

  test('accepts only cycle metadata whose outlook versions are well formed', () => {
    const metadata = {
      id: 'cycle-1',
      workflowId: 'workflow-1',
      cycleDate: '2026-04-24',
      status: 'draft',
      outlookVersions: [],
      createdAt: '2026-04-24T00:00:00.000Z',
      updatedAt: '2026-04-24T00:00:00.000Z',
    };
    const version = { version: 1, status: 'in-progress', createdAt: '2026-04-24T00:00:00.000Z' };

    expect(parseRestorableCycleMetadata(metadata)).toBe(metadata);
    expect(parseRestorableCycleMetadata({ ...metadata, outlookVersions: [version] })).not.toBeNull();

    expect(parseRestorableCycleMetadata(null)).toBeNull();
    expect(parseRestorableCycleMetadata('metadata')).toBeNull();
    expect(parseRestorableCycleMetadata([])).toBeNull();
    expect(parseRestorableCycleMetadata({ id: 'cycle-1' })).toBeNull();
    expect(parseRestorableCycleMetadata({ ...metadata, outlookVersions: 'nope' })).toBeNull();
    expect(parseRestorableCycleMetadata({ ...metadata, outlookVersions: [null] })).toBeNull();
    expect(parseRestorableCycleMetadata({ ...metadata, outlookVersions: [{ id: 'v1' }] })).toBeNull();
    expect(parseRestorableCycleMetadata({ ...metadata, outlookVersions: [{ ...version, version: '1' }] })).toBeNull();
    expect(parseRestorableCycleMetadata({ ...metadata, outlookVersions: [version, undefined] })).toBeNull();
  });

  test('drops untrusted map view and metadata from an import result', () => {
    const dispatch = jest.fn();
    const result = {
      workspaceId: 'severe',
      format: 'json',
      warnings: [],
      forecastCycle: createForecastCycle(),
      mapView: { center: [Infinity, 0], zoom: 1e308 },
      cycleMetadata: { id: 'cycle-1' },
    } as unknown as ForecastImportResult;

    expect(applyForecastImportResult(result, dispatch, { current: null } as never, 'severe')).toBeNull();
    const types = dispatch.mock.calls.map(([action]) => (action as { type: string }).type);
    expect(types).toContain('forecast/importForecastCycle');
    expect(types).not.toContain('forecast/setMapView');
    expect(types).not.toContain('forecast/setWorkflowMetadata');
  });

  test('applies a valid map view and metadata from an import result', () => {
    const dispatch = jest.fn();
    const mapView = { center: [39.8, -98.5] as [number, number], zoom: 4 };
    const cycleMetadata = {
      id: 'cycle-1',
      workflowId: 'workflow-1',
      cycleDate: '2026-04-24',
      status: 'draft',
      outlookVersions: [],
      createdAt: '2026-04-24T00:00:00.000Z',
      updatedAt: '2026-04-24T00:00:00.000Z',
    };
    const result = {
      workspaceId: 'severe',
      format: 'json',
      warnings: [],
      forecastCycle: createForecastCycle(),
      mapView,
      cycleMetadata,
    } as unknown as ForecastImportResult;

    expect(applyForecastImportResult(result, dispatch, { current: null } as never, 'severe')).toBeNull();
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'forecast/setMapView', payload: mapView }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'forecast/setWorkflowMetadata', payload: cycleMetadata }));
  });

  test('ignores untrusted map view and metadata when restoring a session', () => {
    const payload = serializeForecastWorkspace(
      'severe',
      createForecastCycle(),
      { center: [39.8, -98.5], zoom: 4 },
    ) as unknown as { forecast: Record<string, unknown> };
    localStorage.setItem(getAutoSaveStorageKey(null, 'severe'), JSON.stringify({
      ...payload,
      forecast: {
        ...payload.forecast,
        mapView: { center: [1e308, 'west'], zoom: 1e308 },
        cycleMetadata: { id: 'cycle-1' },
      },
    }));
    const dispatch = jest.fn();

    try {
      const { unmount } = renderHook(() => useSessionRestore(
        dispatch,
        jest.fn(),
        {
          forecastCycle: createForecastCycle(),
          discussionDraftsByScope: {},
          currentMapView: { center: [0, 0] as [number, number], zoom: 4 },
          workflowMetadata: undefined,
        },
        null,
        'severe',
      ));

      const types = dispatch.mock.calls.map(([action]) => (action as { type: string }).type);
      expect(types).toContain('forecast/restoreForecastCycle');
      expect(types).not.toContain('forecast/setMapView');
      expect(types).not.toContain('forecast/setWorkflowMetadata');
      unmount();
    } finally {
      localStorage.clear();
    }
  });
});

describe('reloadAutoSaveFromOtherTab', () => {
  beforeEach(() => {
    resetAutoSaveVersionGuard();
  });

  afterEach(() => {
    localStorage.clear();
  });

  test("loads the other tab's saved Severe version and clears the conflict", () => {
    const key = getAutoSaveStorageKey(null, 'severe');
    const otherTabPayload = serializeForecastWorkspace(
      'severe',
      createForecastCycle(),
      { center: [39.8, -98.5], zoom: 5 },
    );
    rememberAutoSaveVersion(key);
    localStorage.setItem(key, JSON.stringify(otherTabPayload));
    observeAutoSaveStorage(key);
    const dispatch = jest.fn();
    const addToast = jest.fn();

    const loaded = reloadAutoSaveFromOtherTab({ dispatch, addToast, userId: null, workspaceId: 'severe' });

    expect(loaded).toBe(true);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'forecast/importForecastCycle' }));
    expect(addToast).toHaveBeenCalledWith("Loaded the other tab's version.", 'success');
    expect(isAutoSaveConflicted(key)).toBe(false);
  });

  test('keeps the conflict when the other tab version is missing or unreadable', () => {
    const key = getAutoSaveStorageKey(null, 'severe');
    rememberAutoSaveVersion(key);
    localStorage.setItem(key, 'not json');
    observeAutoSaveStorage(key);
    const dispatch = jest.fn();
    const addToast = jest.fn();

    const loaded = reloadAutoSaveFromOtherTab({ dispatch, addToast, userId: null, workspaceId: 'severe' });

    expect(loaded).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
    expect(addToast).toHaveBeenCalledWith("The other tab's version could not be loaded.", 'error');
    expect(isAutoSaveConflicted(key)).toBe(true);
  });
});

describe('useSessionRestore and an open cross-tab conflict', () => {
  const key = getAutoSaveStorageKey(null, 'severe');
  const otherTabValue = () => JSON.stringify(serializeForecastWorkspace(
    'severe',
    createForecastCycle(),
    { center: [39.8, -98.5], zoom: 9 },
  ));

  /** Leaves this tab on its own saved version, then has the other tab save over it. */
  const openConflictFromOtherTab = (value: string) => {
    localStorage.setItem(key, JSON.stringify({ marker: 'this-tab' }));
    rememberAutoSaveVersion(key);
    localStorage.setItem(key, value);
    observeAutoSaveStorage(key);
    expect(isAutoSaveConflicted(key)).toBe(true);
  };

  beforeEach(() => {
    resetAutoSaveVersionGuard();
  });

  afterEach(() => {
    resetAutoSaveVersionGuard();
    localStorage.clear();
  });

  test('clears the conflict when the editor restores the stored autosave after a remount', () => {
    const storedValue = otherTabValue();
    openConflictFromOtherTab(storedValue);
    const dispatch = jest.fn();

    const { unmount } = renderHook(() => useSessionRestore(
      dispatch,
      jest.fn(),
      {
        forecastCycle: createForecastCycle(),
        discussionDraftsByScope: {},
        currentMapView: { center: [0, 0] as [number, number], zoom: 4 },
        workflowMetadata: undefined,
      },
      null,
      'severe',
    ));

    const types = dispatch.mock.calls.map(([action]) => (action as { type: string }).type);
    expect(types).toContain('forecast/restoreForecastCycle');
    expect(isAutoSaveConflicted(key)).toBe(false);
    expect(localStorage.getItem(key)).toBe(storedValue);
    unmount();
  });

  test('keeps the conflict and the other tab save when the restore is skipped', () => {
    const storedValue = otherTabValue();
    openConflictFromOtherTab(storedValue);
    const dispatch = jest.fn();

    const { unmount } = renderHook(() => useSessionRestore(
      dispatch,
      jest.fn(),
      {
        forecastCycle: createForecastCycle(),
        // In-memory discussion drafts make the editor skip the stored restore.
        discussionDraftsByScope: { 'severe:day1': { text: 'live draft' } } as never,
        currentMapView: { center: [0, 0] as [number, number], zoom: 4 },
        workflowMetadata: undefined,
      },
      null,
      'severe',
    ));

    const types = dispatch.mock.calls.map(([action]) => (action as { type: string }).type);
    expect(types).not.toContain('forecast/restoreForecastCycle');
    expect(isAutoSaveConflicted(key)).toBe(true);
    expect(localStorage.getItem(key)).toBe(storedValue);
    unmount();
  });
});
