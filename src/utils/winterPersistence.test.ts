import { createInitialWinterForecast, type WinterForecast } from '../types/winter';
import {
  classifyWinterSave,
  createWinterSave,
  exportWinterJson,
  getWinterStorageKey,
  importWinterJson,
  loadWinterAutosave,
  loadWinterAutosaveOutcome,
  restoreWinterSave,
  saveWinterAutosave,
} from './winterPersistence';

const polygon = { type: 'Polygon' as const, coordinates: [[[-97, 35], [-96, 35], [-96, 36], [-97, 36], [-97, 35]]] };

/** Builds a forecast that covers every Winter collection. */
const fullForecast = (): WinterForecast => ({
  ...createInitialWinterForecast(),
  amountUnit: 'centimeters',
  discussion: 'Snow spreads from west to east overnight. Ice is possible after midnight.',
  windows: [
    { id: 'window-1', name: 'Saturday night period', kind: 'period', startsAt: '2026-12-12T18:00:00Z', endsAt: '2026-12-13T06:00:00Z' },
    { id: 'window-2', name: 'Sunday event', kind: 'event', startsAt: '2026-12-13T00:00:00Z', endsAt: '2026-12-13T18:00:00Z' },
    { id: 'window-3', name: 'Next week period', kind: 'period', startsAt: '2026-12-20T00:00:00Z', endsAt: '2026-12-21T00:00:00Z' },
  ],
  layers: [
    {
      id: 'layer-1',
      windowId: 'window-1',
      name: 'Snow accumulation',
      precipitationType: 'snow',
      displayMode: 'categorical',
      categories: [
        { id: 'cat-1', label: '2 to 5', color: '#7dd3fc', minAmount: 2, maxAmount: 5 },
        { id: 'cat-2', label: '4 to 8, overlapping on purpose', color: '#38bdf8', minAmount: 4, maxAmount: 8 },
        { id: 'cat-3', label: '12 and up, gap before it', color: '#0284c7', minAmount: 12, maxAmount: null },
        { id: 'cat-4', label: 'Up to 1', color: '#e0f2fe', minAmount: null, maxAmount: 1 },
      ],
      thresholds: [],
      visible: true,
    },
    {
      id: 'layer-2',
      windowId: null,
      name: 'Ice probability',
      precipitationType: 'ice',
      displayMode: 'probabilistic',
      categories: [],
      thresholds: [70, 10, 40],
      visible: false,
    },
  ],
  areas: [
    {
      id: 'area-1',
      layerId: 'layer-1',
      windowId: 'window-1',
      categoryId: 'cat-2',
      threshold: null,
      geometry: polygon,
      createdAt: '2026-12-12T12:00:00Z',
      updatedAt: '2026-12-12T12:00:00Z',
    },
    {
      id: 'area-2',
      layerId: 'layer-2',
      windowId: null,
      categoryId: null,
      threshold: 40,
      geometry: { type: 'MultiPolygon' as const, coordinates: [[[[-97, 35], [-96, 35], [-96, 36], [-97, 36], [-97, 35]]]] },
      createdAt: '2026-12-12T12:00:00Z',
      updatedAt: '2026-12-12T12:30:00Z',
    },
  ],
  timeline: [
    { id: 'entry-1', windowId: 'window-1', at: '2026-12-13T00:00:00Z', title: 'Changeover to sleet', detail: 'Watch for freezing rain after midnight.' },
    { id: 'entry-2', windowId: null, at: '2026-12-13T06:00:00Z', title: 'Unlinked note' },
  ],
});

describe('Winter persistence', () => {
  beforeEach(() => localStorage.clear());

  test('round trips a versioned forecast through JSON export and import', () => {
    const forecast = fullForecast();
    const transfer = exportWinterJson(forecast);
    expect(transfer.filename).toMatch(/^gfc-winter-forecast-/);
    const parsed = JSON.parse(transfer.json) as Record<string, unknown>;
    expect(parsed).toMatchObject({ schemaVersion: 1, workspaceId: 'winter' });
    expect(importWinterJson(transfer.json)).toEqual(forecast);
  });

  test('accepts overlapping windows, category overlaps and gaps, and any thresholds', () => {
    // The fixture holds two overlapping windows and a third after a gap,
    // category ranges that overlap and leave a gap, an open ended category,
    // and thresholds out of order. None of that is malformed Winter data.
    expect(() => createWinterSave(fullForecast())).not.toThrow();
    expect(classifyWinterSave(createWinterSave(fullForecast())).ok).toBe(true);
  });

  test('accepts links that name entries which are no longer in the forecast', () => {
    const forecast = fullForecast();
    const staleLinks: WinterForecast = {
      ...forecast,
      layers: [{ ...forecast.layers[0], windowId: 'deleted-window' }],
      areas: [{ ...forecast.areas[0], layerId: 'deleted-layer', windowId: 'deleted-window', categoryId: 'deleted-category' }],
      timeline: [{ ...forecast.timeline[0], windowId: 'deleted-window' }],
    };
    expect(() => createWinterSave(staleLinks)).not.toThrow();
    expect(importWinterJson(exportWinterJson(staleLinks).json)).toEqual(staleLinks);
  });

  test('rejects other workspaces, unknown owners, and unsupported versions without touching the input', () => {
    const save = createWinterSave(createInitialWinterForecast());
    expect(classifyWinterSave({ ...save, workspaceId: 'severe' })).toMatchObject({ ok: false });
    expect(classifyWinterSave({ ...save, workspaceId: 'mesoscale' })).toMatchObject({ ok: false });
    expect(classifyWinterSave({ ...save, workspaceId: 'future-workspace' })).toMatchObject({ ok: false });
    expect(classifyWinterSave({ ...save, schemaVersion: 2 })).toMatchObject({ ok: false, reason: expect.stringMatching(/version/i) });
    expect(classifyWinterSave({ schemaVersion: 1, workspaceId: 'winter' })).toMatchObject({ ok: false });
    expect(classifyWinterSave({ ...save, extra: true })).toMatchObject({ ok: false });

    const malformed = { ...save, forecast: { ...save.forecast, windows: [{ id: 'w', name: 'Broken' }] } };
    const snapshot = JSON.stringify(malformed);
    expect(classifyWinterSave(malformed).ok).toBe(false);
    expect(JSON.stringify(malformed)).toBe(snapshot);
  });

  test('rejects malformed forecasts through create, restore, and import', () => {
    const base = fullForecast();
    const invertedWindow = { ...base, windows: [{ ...base.windows[0], startsAt: '2026-12-13T06:00:00Z', endsAt: '2026-12-12T18:00:00Z' }] };
    expect(() => createWinterSave(invertedWindow)).toThrow(/window/i);

    const negativeAmount = {
      ...base,
      layers: [{ ...base.layers[0], categories: [{ id: 'cat-x', label: 'Below zero', color: '#ffffff', minAmount: -1, maxAmount: 2 }] }],
    };
    expect(() => createWinterSave(negativeAmount)).not.toThrow();

    const badColor = {
      ...base,
      layers: [{ ...base.layers[0], categories: [{ id: 'cat-x', label: 'Named color', color: 'red', minAmount: 0, maxAmount: 2 }] }],
    };
    expect(() => createWinterSave(badColor)).toThrow(/layer/i);

    const duplicateWindows = { ...base, windows: [base.windows[0], { ...base.windows[1], id: 'window-1' }] };
    expect(() => createWinterSave(duplicateWindows)).toThrow(/unique/i);

    const badRing = { ...base, areas: [{ ...base.areas[0], geometry: { type: 'Polygon', coordinates: [[[-97, 35], [-96, 35], [-96, 36], [-97, 36]]] } }] };
    expect(() => createWinterSave(badRing as never)).toThrow(/area/i);

    const chosenThresholds = { ...base, layers: [{ ...base.layers[1], thresholds: [-20, 140] }, base.layers[0]], areas: [{ ...base.areas[1], threshold: 140 }, base.areas[0]] };
    expect(() => createWinterSave(chosenThresholds)).not.toThrow();

    expect(() => createWinterSave({ ...base, extra: true } as never)).toThrow(/unsupported fields/i);
    expect(() => createWinterSave({ ...base, amountUnit: 'yards' } as never)).toThrow(/amount unit/i);
    expect(() => importWinterJson(JSON.stringify({ workspaceId: 'severe' }))).toThrow(/different forecast workspace/i);
    expect(() => importWinterJson(JSON.stringify(createWinterSave(base)), 'severe')).toThrow(/only be imported into the Winter workspace/i);
    expect(() => importWinterJson('not json')).toThrow();
  });

  test('rejects an oversized discussion', () => {
    const tooLong = { ...createInitialWinterForecast(), discussion: 'x'.repeat(50001) };
    expect(() => createWinterSave(tooLong)).toThrow(/exceeds/i);
  });

  test('stores and restores under the scoped Winter autosave key only', () => {
    const forecast = fullForecast();
    saveWinterAutosave(forecast, 'user-1');
    expect(getWinterStorageKey('user-1')).toBe('forecastData:winter:user-user-1');
    expect(getWinterStorageKey(null)).toBe('forecastData:winter:anonymous');
    expect(loadWinterAutosave('user-1')).toEqual(forecast);
    expect(localStorage.getItem('forecastData:user-user-1')).toBeNull();
    expect(localStorage.getItem('forecastData:mesoscale:user-user-1')).toBeNull();
  });

  test('reports a rejected stored save instead of hiding it behind the fallback', () => {
    expect(loadWinterAutosaveOutcome(null)).toEqual({ forecast: createInitialWinterForecast(), rejectedStoredSave: false });

    localStorage.setItem(getWinterStorageKey(null), JSON.stringify({ schemaVersion: 1, workspaceId: 'winter', forecast: { nope: true } }));
    expect(loadWinterAutosaveOutcome(null)).toEqual({ forecast: createInitialWinterForecast(), rejectedStoredSave: true });

    localStorage.setItem(getWinterStorageKey(null), 'not json');
    expect(loadWinterAutosaveOutcome(null).rejectedStoredSave).toBe(true);

    const forecast = fullForecast();
    saveWinterAutosave(forecast, null);
    expect(loadWinterAutosaveOutcome(null)).toEqual({ forecast, rejectedStoredSave: false });
  });

  test('falls back to an empty forecast when the stored save is malformed', () => {
    localStorage.setItem(getWinterStorageKey(null), JSON.stringify({ schemaVersion: 1, workspaceId: 'winter', forecast: { nope: true } }));
    expect(loadWinterAutosave(null)).toEqual(createInitialWinterForecast());
    localStorage.setItem(getWinterStorageKey(null), 'not json');
    expect(loadWinterAutosave(null)).toEqual(createInitialWinterForecast());
  });
});

describe('Winter title in the save envelope', () => {
  it('loads a save written before titles existed with an empty title', () => {
    const { title: _title, ...untitled } = createInitialWinterForecast();
    const envelope = { schemaVersion: 1, workspaceId: 'winter', forecast: untitled };
    expect(classifyWinterSave(envelope).ok).toBe(true);
    expect(restoreWinterSave(envelope).title).toBe('');
  });

  it('keeps a title written by the editor through save and restore', () => {
    const forecast = { ...createInitialWinterForecast(), title: 'Lake effect' };
    expect(restoreWinterSave(JSON.parse(JSON.stringify(createWinterSave(forecast)))).title).toBe('Lake effect');
  });

  it('rejects a title longer than the saved limit', () => {
    const forecast = { ...createInitialWinterForecast(), title: 'x'.repeat(121) };
    expect(classifyWinterSave({ schemaVersion: 1, workspaceId: 'winter', forecast }).ok).toBe(false);
  });
});
