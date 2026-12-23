/**
 * Auto-categorical hook test boundary: this suite verifies derived categorical
 * risk synchronization, debounce behavior, and dispatch decisions for forecast
 * geometry without mounting the complete forecast editor.
 */
import React from 'react';
import { Provider } from 'react-redux';
import { act, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import useAutoCategorical, { signatureFromOutlookMap } from '../useAutoCategorical';
import {
  processDay12OutlooksToCategorical,
  processDay3OutlooksToCategorical,
  processOutlooksToCategorical,
} from '../autoCategoricalProcessing';
import { CategoricalDerivationError } from '../categoricalErrors';
import type { DerivationController, DerivationResult } from '../categoricalWorker';
import { DayType, ForecastCycle, OutlookData } from '../../types/outlooks';
import { createEmptyOutlook, INITIAL_TIMESTAMP } from '../../store/forecastStateFactory';
import { Feature, Polygon } from 'geojson';
import * as turf from '@turf/turf';
import { captureException } from '@sentry/react';
import forecastReducer, {
  addFeature,
  applyAutoCategoricalSync,
  copyFeaturesFromPrevious,
  importForecastCycle,
  redoLastEdit,
  removeFeature,
  restoreForecastCycle,
  setAutoCategoricalError,
  setForecastDay,
  undoLastEdit,
  updateFeature,
} from '../../store/forecastSlice';

const mockUuid = jest.fn(() => 'mock-uuid');

jest.mock('@sentry/react', () => ({ captureException: jest.fn() }));
jest.mock('uuid', () => ({
  v4: () => mockUuid(),
}));

jest.mock('@turf/turf', () => {
  const actual = jest.requireActual<typeof import('@turf/turf')>('@turf/turf');
  return {
    ...actual,
    featureCollection: jest.fn((...args: Parameters<typeof actual.featureCollection>) =>
      actual.featureCollection(...args)),
    union: jest.fn((...args: Parameters<typeof actual.union>) => actual.union(...args)),
    difference: jest.fn((...args: Parameters<typeof actual.difference>) => actual.difference(...args)),
    intersect: jest.fn((...args: Parameters<typeof actual.intersect>) => actual.intersect(...args)),
  };
});

const makeFeature = (id: string): Feature<Polygon> => ({
  type: 'Feature',
  id,
  geometry: { type: 'Polygon', coordinates: [[[0,0],[1,0],[1,1],[0,1],[0,0]]] },
  properties: {}
});

const makeProbabilisticFeature = (id: string, offset: number): Feature<Polygon> => ({
  type: 'Feature',
  id,
  geometry: {
    type: 'Polygon',
    coordinates: [[
      [offset, offset],
      [offset + 1, offset],
      [offset + 1, offset + 1],
      [offset, offset + 1],
      [offset, offset],
    ]]
  },
  properties: {
    outlookType: 'tornado',
    probability: '30%',
    isSignificant: false
  }
});

test('signature tokens are stable for reordering and change for replacement geometry', () => {
  const first = makeProbabilisticFeature('first', 0);
  const second = makeProbabilisticFeature('second', 3);
  const ordered = new Map([['30%', [first]], ['45%', [second]]]);
  const reordered = new Map([['45%', [second]], ['30%', [first]]]);
  const replacement = { ...first, geometry: { ...first.geometry, coordinates: [[[9, 9], [10, 9], [10, 10], [9, 9]]] } };

  expect(signatureFromOutlookMap('tornado', ordered)).toBe(signatureFromOutlookMap('tornado', reordered));
  expect(signatureFromOutlookMap('tornado', ordered)).not.toBe(
    signatureFromOutlookMap('tornado', new Map([['30%', [replacement]], ['45%', [second]]] ))
  );
});

const makeSquare = (id: string, offset: number, size = 2): Feature<Polygon> => ({
  type: 'Feature',
  id,
  geometry: {
    type: 'Polygon',
    coordinates: [[
      [offset, offset],
      [offset + size, offset],
      [offset + size, offset + size],
      [offset, offset + size],
      [offset, offset],
    ]],
  },
  properties: {},
});

const createStore = () => configureStore({
  reducer: {
    forecast: forecastReducer
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware({
    serializableCheck: false,
    immutableCheck: false
  })
});

const HookHarness: React.FC<{ controllerFactory?: () => DerivationController }> = ({ controllerFactory }) => {
  useAutoCategorical(controllerFactory);
  return null;
};

const createControlledController = () => {
  const requests: Array<{
    requestId: number;
    resolve: (result: DerivationResult) => void;
  }> = [];
  const controller: DerivationController = {
    derive: (requestId, _day, _outlooks) => new Promise((resolve) => {
      requests.push({ requestId, resolve });
    }),
    dispose: jest.fn(),
  };
  return { controller, requests };
};

const getCategoricalFeatures = (store: ReturnType<typeof createStore>) =>
  store.getState().forecast.forecastCycle.days[1]?.data.categorical?.get('ENH') || [];

describe('processOutlooksToCategorical', () => {
  beforeEach(() => {
    mockUuid.mockReset();
    mockUuid.mockImplementation(() => 'mock-uuid');
    const actual = jest.requireActual<typeof import('@turf/turf')>('@turf/turf');
    const unionMock = turf.union as jest.MockedFunction<typeof turf.union>;
    unionMock.mockReset();
    unionMock.mockImplementation((...args) => actual.union(...args));
    const intersectMock = turf.intersect as jest.MockedFunction<typeof turf.intersect>;
    intersectMock.mockReset();
    intersectMock.mockImplementation((...args) => actual.intersect(...args));
  });

  test('returns empty array for empty outlooks', () => {
    const outlooks: OutlookData = {
      tornado: new Map(),
      wind: new Map(),
      hail: new Map(),
      categorical: new Map()
    };

    const result = processOutlooksToCategorical(outlooks);
    expect(result.length).toBe(0);
  });

  test('converts single tornado probability to categorical feature', () => {
    const feature = makeFeature('t1');
    const outlooks: OutlookData = {
      tornado: new Map([['30%', [feature]]]),
      wind: new Map(),
      hail: new Map(),
      categorical: new Map()
    };

    const result = processOutlooksToCategorical(outlooks);
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((feature) => feature.properties?.outlookType === 'categorical')).toBe(true);
    expect(result.some((feature) => feature.properties?.probability === 'ENH')).toBe(true);
  });

  test('ignores day 4-8 and missing day 3 total severe data', () => {
    const outlooks: OutlookData = {
      tornado: new Map([['30%', [makeFeature('t1')]]]),
      wind: new Map(),
      hail: new Map(),
      categorical: new Map()
    };

    expect(processOutlooksToCategorical(outlooks, 4)).toEqual([]);
    expect(processDay3OutlooksToCategorical(outlooks)).toEqual([]);
  });

  test('converts day 3 total severe and filters invalid geometries', () => {
    mockUuid.mockReturnValueOnce('day3-id');
    const outlooks: OutlookData = {
      tornado: new Map(),
      wind: new Map(),
      hail: new Map(),
      categorical: new Map(),
      totalSevere: new Map([
        ['30%', [makeFeature('valid'), { type: 'Feature', id: 'bad', geometry: { type: 'Point', coordinates: [0, 0] }, properties: {} } as never]],
      ]),
    };

    const result = processDay3OutlooksToCategorical(outlooks);
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].id).toBe('day3-id');
    expect(result[0].properties?.outlookType).toBe('categorical');
  });

  test.each([
    [
      'empty legacy plain-object maps',
      { tornado: {}, wind: {}, hail: {}, categorical: {} },
      0,
    ],
    [
      'legacy plain-object wind probabilities',
      { tornado: {}, wind: { '30%': [makeFeature('wind')] }, hail: new Map(), categorical: {} },
      1,
    ],
  ] as const)(
    'GFC-WEB-7: processDay12OutlooksToCategorical tolerates %s',
    (_label, outlooks, minFeatures) => {
      const typedOutlooks = outlooks as unknown as OutlookData;
      expect(() => processDay12OutlooksToCategorical(typedOutlooks)).not.toThrow();
      const result = processDay12OutlooksToCategorical(typedOutlooks);
      if (minFeatures === 0) {
        expect(result).toEqual([]);
      } else {
        expect(result.length).toBeGreaterThanOrEqual(minFeatures);
      }
    },
  );

  test('handles hatching intersections and union fallbacks for day 1 and day 2', () => {
    const outlooks: OutlookData = {
      tornado: new Map(),
      wind: new Map([
        ['30%', [makeFeature('wind')]],
        ['CIG1', [makeFeature('wind-hatch')]],
      ]),
      hail: new Map([
        ['30%', [makeFeature('hail-a'), makeFeature('hail-b')]],
      ]),
      categorical: new Map()
    };

    expect(processDay12OutlooksToCategorical(outlooks).length).toBeGreaterThan(0);
    expect(processOutlooksToCategorical(outlooks, 2).length).toBeGreaterThan(0);
  });

  test('maps hatching intersections to expected categorical risk levels', () => {
    const outlooks: OutlookData = {
      tornado: new Map(),
      wind: new Map([
        ['30%', [makeSquare('wind-prob', 0)]],
        ['CIG1', [makeSquare('wind-hatch', 0)]],
      ]),
      hail: new Map(),
      categorical: new Map(),
    };

    const result = processDay12OutlooksToCategorical(outlooks);
    expect(result.some((feature) => feature.properties?.probability === 'ENH')).toBe(true);
  });

  test('builds cumulative categorical rings that include lower-tier geometry', () => {
    const outlooks: OutlookData = {
      tornado: new Map(),
      wind: new Map([
        ['5%', [makeSquare('wind-mrgl', 0)]],
        ['30%', [makeSquare('wind-slgt', 4)]],
      ]),
      hail: new Map(),
      categorical: new Map(),
    };

    const result = processDay12OutlooksToCategorical(outlooks);
    const marginal = result.find((feature) => feature.properties?.probability === 'MRGL');
    const slight = result.find((feature) => feature.properties?.probability === 'SLGT');

    expect(marginal).toBeDefined();
    expect(slight).toBeDefined();
    expect(turf.booleanContains(marginal as Feature<Polygon>, slight as Feature<Polygon>)).toBe(true);
  });

  test('avoids redundant turf.featureCollection calls in hatching loops', () => {
    const outlooks: OutlookData = {
      tornado: new Map(),
      wind: new Map([
        ['30%', [makeSquare('wind-prob', 0)]],
        ['CIG3', [makeSquare('wind-cig3', 0)]],
        ['CIG2', [makeSquare('wind-cig2', 0)]],
        ['CIG1', [makeSquare('wind-cig1', 0)]],
      ]),
      hail: new Map(),
      categorical: new Map(),
    };

    const featureCollectionMock = turf.featureCollection as jest.MockedFunction<typeof turf.featureCollection>;
    featureCollectionMock.mockClear();
    processDay12OutlooksToCategorical(outlooks);

    // Hatching unions may still allocate collections; intersect/difference should not per CIG iteration.
    expect(featureCollectionMock.mock.calls.length).toBeLessThanOrEqual(3);
  });

  test('applies day 3 hatching and cumulative risk generation', () => {
    const outlooks: OutlookData = {
      tornado: new Map(),
      wind: new Map(),
      hail: new Map(),
      categorical: new Map(),
      totalSevere: new Map([
        ['15%', [makeSquare('severe-prob', 0)]],
        ['CIG1', [makeSquare('severe-hatch', 0)]],
        ['5%', [makeSquare('severe-mrgl', 5)]],
      ]),
    };

    const result = processDay3OutlooksToCategorical(outlooks);
    expect(result.some((feature) => feature.properties?.probability === 'SLGT')).toBe(true);
    expect(result.some((feature) => feature.properties?.probability === 'MRGL')).toBe(true);

    const marginal = result.find((feature) => feature.properties?.probability === 'MRGL');
    const slight = result.find((feature) => feature.properties?.probability === 'SLGT');
    expect(turf.booleanContains(marginal as Feature<Polygon>, slight as Feature<Polygon>)).toBe(true);
  });

  // Since we use turf intersection, robust testing requires valid geometries and turf mocking or integration.
  // The simple object identity checks are no longer valid as new features are created.

  test('undoing a probabilistic edit regenerates categorical output', async () => {
    const store = createStore();

    type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
    const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
    render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));

    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
    });

    await waitFor(() => {
      expect(getCategoricalFeatures(store).length).toBeGreaterThan(0);
      expect((getCategoricalFeatures(store)[0].geometry as Polygon).coordinates[0][0]).toEqual([0, 0]);
    });

    act(() => {
      store.dispatch(updateFeature({ feature: makeProbabilisticFeature('feature-1', 3) }));
    });

    await waitFor(() => {
      expect((getCategoricalFeatures(store)[0].geometry as Polygon).coordinates[0][0]).toEqual([3, 3]);
    });

    act(() => {
      store.dispatch(undoLastEdit());
    });

    await waitFor(() => {
      expect((getCategoricalFeatures(store)[0].geometry as Polygon).coordinates[0][0]).toEqual([0, 0]);
    });
  });

  test('deleting the last probabilistic polygon clears generated categorical areas', async () => {
    const store = createStore();
    type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
    const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
    render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));

    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
    });
    await waitFor(() => expect(getCategoricalFeatures(store).length).toBeGreaterThan(0));

    act(() => {
      store.dispatch(removeFeature({ outlookType: 'tornado', probability: '30%', featureId: 'feature-1' }));
    });

    await waitFor(() => {
      const categorical = store.getState().forecast.forecastCycle.days[1]?.data.categorical;
      expect(categorical?.get('ENH')).toBeUndefined();
      expect(Array.from(categorical?.keys() || []).filter((key) => key !== 'TSTM')).toEqual([]);
    });
  });

  test('keeps imported categorical areas when a day has no probabilistic polygons', async () => {
    const store = createStore();
    type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
    const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
    store.dispatch(addFeature({
      feature: { ...makeFeature('imported-mrgl'), properties: { outlookType: 'categorical', probability: 'MRGL' } },
    }));
    render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));

    await new Promise((resolve) => setTimeout(resolve, 25));
    const categorical = store.getState().forecast.forecastCycle.days[1]?.data.categorical;
    expect(categorical?.get('MRGL')?.map((feature) => feature.id)).toEqual(['imported-mrgl']);
  });

  test('keeps Day 3 areas copied onto Day 1 when Day 1 has no probabilistic polygons', async () => {
    const sourceStore = createStore();
    sourceStore.dispatch(setForecastDay(3));
    sourceStore.dispatch(applyAutoCategoricalSync({
      map: new Map([['MRGL', [{
        ...makeFeature('copied-day3'),
        properties: { outlookType: 'categorical', probability: 'MRGL', derivedFrom: 'auto-generated' },
      }]]]),
    }));
    const store = createStore();
    store.dispatch(setForecastDay(1));
    store.dispatch(copyFeaturesFromPrevious({
      sourceCycle: sourceStore.getState().forecast.forecastCycle,
      sourceDay: 3,
      targetDay: 1,
    }));
    type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
    const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
    render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));

    await new Promise((resolve) => setTimeout(resolve, 25));
    const categorical = store.getState().forecast.forecastCycle.days[1]?.data.categorical;
    expect(categorical?.get('MRGL')?.map((feature) => feature.id)).toEqual(['copied-day3']);
  });

  test('a Day 3 area copied onto Day 1 is ordinary content, not auto-generated output', () => {
    const sourceStore = createStore();
    sourceStore.dispatch(setForecastDay(3));
    sourceStore.dispatch(applyAutoCategoricalSync({
      map: new Map([['MRGL', [{
        ...makeFeature('copied-editable'),
        properties: { outlookType: 'categorical', probability: 'MRGL', derivedFrom: 'auto-generated' },
      }]]]),
    }));
    const store = createStore();
    store.dispatch(setForecastDay(1));
    store.dispatch(copyFeaturesFromPrevious({
      sourceCycle: sourceStore.getState().forecast.forecastCycle,
      sourceDay: 3,
      targetDay: 1,
    }));

    // Auto-generated areas are read-only in the editor and skipped by trimming.
    // Day 1 has no totalSevere to regenerate a copy, so it must not carry the marker.
    const copied = store.getState().forecast.forecastCycle.days[1]?.data.categorical?.get('MRGL')?.[0];
    expect(copied?.id).toBe('copied-editable');
    expect(copied?.properties?.derivedFrom).not.toBe('auto-generated');
  });

  test('a manual Day 3 area copied onto Day 1 keeps its own provenance', () => {
    const sourceStore = createStore();
    sourceStore.dispatch(setForecastDay(3));
    sourceStore.dispatch(applyAutoCategoricalSync({
      map: new Map([['MRGL', [{
        ...makeFeature('manual-day3'),
        properties: { outlookType: 'categorical', probability: 'MRGL' },
      }]]]),
    }));
    const store = createStore();
    store.dispatch(setForecastDay(1));
    store.dispatch(copyFeaturesFromPrevious({
      sourceCycle: sourceStore.getState().forecast.forecastCycle,
      sourceDay: 3,
      targetDay: 1,
    }));

    // Only auto-generated provenance is downgraded; a manual area has none to lose.
    const copied = store.getState().forecast.forecastCycle.days[1]?.data.categorical?.get('MRGL')?.[0];
    expect(copied?.properties?.derivedFrom).toBeUndefined();
  });

  test('a generated area copied within the same day group becomes ordinary content on a day with no source', () => {
    const sourceStore = createStore();
    sourceStore.dispatch(setForecastDay(2));
    sourceStore.dispatch(applyAutoCategoricalSync({
      map: new Map([['MRGL', [{
        ...makeFeature('same-group'),
        properties: { outlookType: 'categorical', probability: 'MRGL', derivedFrom: 'auto-generated' },
      }]]]),
    }));
    const store = createStore();
    store.dispatch(setForecastDay(1));
    store.dispatch(copyFeaturesFromPrevious({
      sourceCycle: sourceStore.getState().forecast.forecastCycle,
      sourceDay: 2,
      targetDay: 1,
    }));
    type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
    const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
    render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));

    const categorical = store.getState().forecast.forecastCycle.days[1]?.data.categorical;
    expect(categorical?.get('MRGL')?.map((feature) => feature.id)).toEqual(['same-group']);
    expect(categorical?.get('MRGL')?.[0]?.properties?.derivedFrom).toBe('copied');
  });

  test('clears stale generated categorical areas on a fresh Day 3 mount with no total severe polygons', async () => {
    const store = createStore();
    store.dispatch(setForecastDay(3));
    store.dispatch(applyAutoCategoricalSync({
      map: new Map([['MRGL', [{
        ...makeFeature('stale-day3'),
        properties: { outlookType: 'categorical', probability: 'MRGL', derivedFrom: 'auto-generated' },
      }]]]),
    }));
    type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
    const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
    render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));

    await waitFor(() => {
      const categorical = store.getState().forecast.forecastCycle.days[3]?.data.categorical;
      expect(categorical?.get('MRGL')).toBeUndefined();
    });
  });

  describe('legacy generated areas migrated at load', () => {
    type LegacyDay = { generated: string[]; source?: boolean };
    const legacyFeature = (id: string) => ({
      ...makeFeature(id),
      properties: { outlookType: 'categorical', probability: 'MRGL', derivedFrom: 'auto-generated' },
    });
    const sourceFeature = (day: DayType) => ({
      ...makeProbabilisticFeature(`source-${day}`, 0),
      properties: { outlookType: day === 3 ? 'totalSevere' : 'tornado', probability: '30%', isSignificant: false },
    });
    const renderWithStore = (store: ReturnType<typeof createStore>) => {
      type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
      const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
      render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));
    };
    const mrglFeatures = (store: ReturnType<typeof createStore>, day: DayType) =>
      store.getState().forecast.forecastCycle.days[day]?.data.categorical?.get('MRGL') ?? [];
    const mrglIds = (store: ReturnType<typeof createStore>, day: DayType) =>
      mrglFeatures(store, day).map((feature) => feature.id);

    /**
     * Builds a cycle the way a file or saved-cycle load supplies it: generated MRGL
     * areas on each listed day, with a probabilistic source on days marked `source`.
     */
    const legacyCycle = (
      store: ReturnType<typeof createStore>,
      days: Partial<Record<DayType, LegacyDay>>,
      currentDay: DayType = 1,
    ): ForecastCycle => {
      const current = store.getState().forecast.forecastCycle;
      const nextDays = { ...current.days };
      (Object.entries(days) as Array<[string, LegacyDay]>).forEach(([key, spec]) => {
        const day = Number(key) as DayType;
        const dayData = current.days[day] ?? createEmptyOutlook(day, INITIAL_TIMESTAMP);
        const source = new Map([['30%', [sourceFeature(day)]]]);
        nextDays[day] = {
          ...dayData,
          data: {
            ...dayData.data,
            tornado: spec.source && day !== 3 ? source : new Map(),
            wind: new Map(),
            hail: new Map(),
            totalSevere: spec.source && day === 3 ? source : new Map(),
            categorical: new Map([['MRGL', spec.generated.map(legacyFeature)]]),
          },
        };
      });
      return { ...current, currentDay, days: nextDays };
    };

    test('legacy copied areas survive loading a day with no probabilistic source', () => {
      const store = createStore();
      store.dispatch(importForecastCycle(legacyCycle(store, { 1: { generated: ['legacy-day1'] } })));
      renderWithStore(store);

      expect(mrglIds(store, 1)).toEqual(['legacy-day1']);
      expect(mrglFeatures(store, 1)[0]?.properties?.derivedFrom).toBeUndefined();
    });

    test('legacy copied areas survive day switches', () => {
      const store = createStore();
      store.dispatch(importForecastCycle(legacyCycle(store, {
        1: { generated: ['legacy-day1'] },
        2: { generated: ['legacy-day2'] },
      })));
      renderWithStore(store);

      act(() => { store.dispatch(setForecastDay(2)); });
      expect(mrglIds(store, 2)).toEqual(['legacy-day2']);
      act(() => { store.dispatch(setForecastDay(1)); });
      expect(mrglIds(store, 1)).toEqual(['legacy-day1']);
    });

    test('legacy copied areas in a loaded cycle survive after a source was seen in the previous cycle', async () => {
      const store = createStore();
      renderWithStore(store);
      act(() => { store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) })); });
      await waitFor(() => expect(getCategoricalFeatures(store).length).toBeGreaterThan(0));

      act(() => {
        store.dispatch(restoreForecastCycle(legacyCycle(store, { 1: { generated: ['legacy-loaded'] } })));
      });

      expect(mrglIds(store, 1)).toEqual(['legacy-loaded']);
    });

    test('deleting the last polygon still clears generated areas after switching days away and back', async () => {
      const store = createStore();
      renderWithStore(store);
      act(() => { store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) })); });
      await waitFor(() => expect(getCategoricalFeatures(store).length).toBeGreaterThan(0));

      act(() => { store.dispatch(setForecastDay(2)); });
      act(() => { store.dispatch(setForecastDay(1)); });
      act(() => {
        store.dispatch(removeFeature({ outlookType: 'tornado', probability: '30%', featureId: 'feature-1' }));
      });

      await waitFor(() => {
        const categorical = store.getState().forecast.forecastCycle.days[1]?.data.categorical;
        expect(Array.from(categorical?.keys() || []).filter((key) => key !== 'TSTM')).toEqual([]);
      });
    });

    test('deleting the last polygon clears generated areas loaded with a source, including after undo and redo', async () => {
      const store = createStore();
      store.dispatch(importForecastCycle(legacyCycle(store, { 1: { generated: ['stale-loaded'], source: true } })));
      renderWithStore(store);
      await waitFor(() => expect(getCategoricalFeatures(store).length).toBeGreaterThan(0));
      expect(mrglIds(store, 1)).not.toContain('stale-loaded');

      act(() => { store.dispatch(removeFeature({ outlookType: 'tornado', probability: '30%', featureId: 'source-1' })); });
      await waitFor(() => expect(getCategoricalFeatures(store)).toEqual([]));

      act(() => { store.dispatch(undoLastEdit()); });
      await waitFor(() => expect(getCategoricalFeatures(store).length).toBeGreaterThan(0));

      act(() => { store.dispatch(redoLastEdit()); });
      await waitFor(() => expect(getCategoricalFeatures(store)).toEqual([]));
    });

    test('an area copied in from another day survives when it replaces the day source', async () => {
      const sourceStore = createStore();
      sourceStore.dispatch(setForecastDay(2));
      sourceStore.dispatch(applyAutoCategoricalSync({ map: new Map([['MRGL', [legacyFeature('copied-day2')]]]) }));
      const store = createStore();
      renderWithStore(store);
      act(() => { store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) })); });
      await waitFor(() => expect(getCategoricalFeatures(store).length).toBeGreaterThan(0));

      act(() => {
        store.dispatch(copyFeaturesFromPrevious({
          sourceCycle: sourceStore.getState().forecast.forecastCycle,
          sourceDay: 2,
          targetDay: 1,
        }));
      });

      expect(mrglIds(store, 1)).toEqual(['copied-day2']);
    });

    test('a derivation that lands after switching to a day with no source leaves no generated areas there', async () => {
      const { controller, requests } = createControlledController();
      const store = createStore();
      type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
      const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
      render(React.createElement(
        ProviderComponent,
        { store },
        React.createElement(HookHarness, { controllerFactory: () => controller }),
      ));

      act(() => { store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) })); });
      await waitFor(() => expect(requests.length).toBe(1));
      act(() => { store.dispatch(setForecastDay(3)); });

      await act(async () => {
        requests[0].resolve({
          ok: true,
          features: [{ ...makeFeature('late-day1'), properties: { outlookType: 'categorical', probability: 'ENH', derivedFrom: 'auto-generated' } }],
        } as DerivationResult);
      });

      await waitFor(() => {
        expect(store.getState().forecast.forecastCycle.days[3]?.data.categorical?.get('ENH')).toBeUndefined();
      });
    });
  });

  test('clears a stale derivation error when the generated areas it described are removed', async () => {
    const store = createStore();
    type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
    const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
    render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));

    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
    });
    await waitFor(() => expect(getCategoricalFeatures(store).length).toBeGreaterThan(0));
    act(() => {
      store.dispatch(setAutoCategoricalError({ message: 'Previous categorical geometry was preserved.', day: 1 }));
    });

    act(() => {
      store.dispatch(removeFeature({ outlookType: 'tornado', probability: '30%', featureId: 'feature-1' }));
    });

    await waitFor(() => {
      expect(store.getState().forecast.autoCategoricalError).toBeNull();
    });
  });

  test('clears a derivation error from a first failed derivation once its polygons are deleted', async () => {
    const store = createStore();
    const controlled = createControlledController();
    const ProviderComponent = Provider as unknown as React.ComponentType<{ store: ReturnType<typeof createStore>; children?: React.ReactNode }>;
    render(React.createElement(
      ProviderComponent,
      { store },
      React.createElement(HookHarness, { controllerFactory: () => controlled.controller }),
    ));

    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
    });
    await waitFor(() => expect(controlled.requests).toHaveLength(1));
    await act(async () => {
      controlled.requests[0].resolve({ ok: false, error: 'controlled derivation failure' });
    });
    await waitFor(() => expect(store.getState().forecast.autoCategoricalError).toMatch(/controlled/i));

    act(() => {
      store.dispatch(removeFeature({ outlookType: 'tornado', probability: '30%', featureId: 'feature-1' }));
    });

    await waitFor(() => {
      expect(store.getState().forecast.autoCategoricalError).toBeNull();
    });
  });

  test('a derivation error on one day survives switching to a day with no source, and clears when that day re-derives', async () => {
    const store = createStore();
    const controlled = createControlledController();
    const ProviderComponent = Provider as unknown as React.ComponentType<{ store: ReturnType<typeof createStore>; children?: React.ReactNode }>;
    render(React.createElement(
      ProviderComponent,
      { store },
      React.createElement(HookHarness, { controllerFactory: () => controlled.controller }),
    ));

    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
    });
    await waitFor(() => expect(controlled.requests).toHaveLength(1));
    await act(async () => {
      controlled.requests[0].resolve({ ok: false, error: 'controlled derivation failure' });
    });
    await waitFor(() => expect(store.getState().forecast.autoCategoricalError).toMatch(/controlled/i));

    // Day 3 has no total severe polygons, so it has no source and runs the cleanup.
    act(() => {
      store.dispatch(setForecastDay(3));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    expect(store.getState().forecast.autoCategoricalError).toMatch(/controlled/i);

    // Day 4 skips the effect entirely, so the Day 1 error must survive it too.
    act(() => {
      store.dispatch(setForecastDay(4));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    expect(store.getState().forecast.autoCategoricalError).toMatch(/controlled/i);

    // Returning to Day 1 re-derives it; a successful derivation clears its error.
    act(() => {
      store.dispatch(setForecastDay(1));
    });
    await waitFor(() => expect(controlled.requests).toHaveLength(2));
    await act(async () => {
      controlled.requests[1].resolve({ ok: true, features: [] });
    });
    await waitFor(() => expect(store.getState().forecast.autoCategoricalError).toBeNull());
  });

  test('a successful derivation on another day does not clear the Day 1 error', async () => {
    const store = createStore();
    const controlled = createControlledController();
    const ProviderComponent = Provider as unknown as React.ComponentType<{ store: ReturnType<typeof createStore>; children?: React.ReactNode }>;
    render(React.createElement(
      ProviderComponent,
      { store },
      React.createElement(HookHarness, { controllerFactory: () => controlled.controller }),
    ));

    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
    });
    await waitFor(() => expect(controlled.requests).toHaveLength(1));
    await act(async () => {
      controlled.requests[0].resolve({ ok: false, error: 'controlled derivation failure' });
    });
    await waitFor(() => expect(store.getState().forecast.autoCategoricalError).toMatch(/controlled/i));

    // Day 2 derives successfully; that must not dismiss the Day 1 error.
    act(() => {
      store.dispatch(setForecastDay(2));
    });
    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-2', 3) }));
    });
    await waitFor(() => expect(controlled.requests).toHaveLength(2));
    await act(async () => {
      controlled.requests[1].resolve({ ok: true, features: [] });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    expect(store.getState().forecast.autoCategoricalError).toMatch(/controlled/i);
  });

  test('does not re-derive after publishing the same categorical output', async () => {
    const store = createStore();
    let categoricalUpdates = 0;
    let previousCategorical = store.getState().forecast.forecastCycle.days[1]?.data.categorical;
    const unsubscribe = store.subscribe(() => {
      const categorical = store.getState().forecast.forecastCycle.days[1]?.data.categorical;
      if (categorical !== previousCategorical) {
        categoricalUpdates += 1;
        previousCategorical = categorical;
      }
    });

    type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
    const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
    render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));

    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
    });

    await waitFor(() => {
      expect(getCategoricalFeatures(store).length).toBeGreaterThan(0);
      expect(categoricalUpdates).toBe(1);
    });

    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(categoricalUpdates).toBe(1);
    unsubscribe();
  });

  test('re-derives the newest edit that arrives during processing', async () => {
    const store = createStore();
    const controlled = createControlledController();
    const ProviderComponent = Provider as unknown as React.ComponentType<{ store: ReturnType<typeof createStore>; children?: React.ReactNode }>;
    render(React.createElement(
      ProviderComponent,
      { store },
      React.createElement(HookHarness, { controllerFactory: () => controlled.controller }),
    ));

    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
    });
    await waitFor(() => expect(controlled.requests).toHaveLength(1));

    act(() => {
      store.dispatch(updateFeature({ feature: makeProbabilisticFeature('feature-1', 3) }));
    });
    await act(async () => {
      controlled.requests[0].resolve({ ok: true, features: [] });
    });

    await waitFor(() => expect(controlled.requests).toHaveLength(2));
    expect(controlled.requests[1].requestId).toBeGreaterThan(controlled.requests[0].requestId);
  });

  test('does not retry a failed hash on unrelated updates but retries a new geometry', async () => {
    const store = createStore();
    const controlled = createControlledController();
    const ProviderComponent = Provider as unknown as React.ComponentType<{ store: ReturnType<typeof createStore>; children?: React.ReactNode }>;
    render(React.createElement(
      ProviderComponent,
      { store },
      React.createElement(HookHarness, { controllerFactory: () => controlled.controller }),
    ));

    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
    });
    await waitFor(() => expect(controlled.requests).toHaveLength(1));

    await act(async () => {
      controlled.requests[0].resolve({ ok: false, error: 'controlled derivation failure' });
    });
    await waitFor(() => expect(store.getState().forecast.autoCategoricalError).toMatch(/controlled/i));

    act(() => {
      store.dispatch(addFeature({
        feature: {
          ...makeFeature('manual-tstm'),
          properties: { outlookType: 'categorical', probability: 'TSTM' },
        },
      }));
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(controlled.requests).toHaveLength(1);

    act(() => {
      store.dispatch(updateFeature({ feature: makeProbabilisticFeature('feature-1', 3) }));
    });
    await waitFor(() => expect(controlled.requests).toHaveLength(2));
  });

  test('preserves manual TSTM geometry when regenerating categorical output', async () => {
    const store = createStore();
    type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
    const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
    render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));

    act(() => {
      store.dispatch(addFeature({
        feature: {
          ...makeFeature('manual-tstm'),
          properties: { outlookType: 'categorical', probability: 'TSTM' },
        }
      }));
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
    });

    await waitFor(() => {
      const categorical = store.getState().forecast.forecastCycle.days[1]?.data.categorical;
      expect(categorical?.get('TSTM')?.[0].id).toBe('manual-tstm');
      expect(categorical?.get('ENH')?.length).toBeGreaterThan(0);
    });
  });

  test('union failure throws a CategoricalDerivationError instead of publishing partial geometry', () => {
    const outlooks: OutlookData = {
      tornado: new Map([['30%', [makeFeature('t1'), makeFeature('t2')]]]),
      wind: new Map(),
      hail: new Map(),
      categorical: new Map(),
    };

    const unionMock = turf.union as jest.MockedFunction<typeof turf.union>;
    unionMock.mockImplementationOnce(() => {
      throw new Error('turf union exploded');
    });
    unionMock.mockImplementationOnce(() => {
      throw new Error('turf union exploded');
    });

    expect(() => processDay12OutlooksToCategorical(outlooks)).toThrow(CategoricalDerivationError);
    expect(() => processDay12OutlooksToCategorical(outlooks)).toThrow(/union/i);
  });

  test('union failure is reported to Sentry with the polygon count', () => {
    const outlooks: OutlookData = {
      tornado: new Map([['30%', [makeFeature('t1'), makeFeature('t2')]]]),
      wind: new Map(),
      hail: new Map(),
      categorical: new Map(),
    };
    const unionMock = turf.union as jest.MockedFunction<typeof turf.union>;
    unionMock.mockImplementationOnce(() => {
      throw new Error('Unable to complete output ring');
    });
    (captureException as jest.Mock).mockClear();

    expect(() => processDay12OutlooksToCategorical(outlooks)).toThrow(CategoricalDerivationError);
    expect(captureException).toHaveBeenCalledWith(
      expect.any(CategoricalDerivationError),
      expect.objectContaining({
        tags: { featureOperation: 'derive-categorical' },
        extra: expect.objectContaining({ polygonCount: 2 }),
      }),
    );
  });

  test('single-feature union never throws and returns the feature unchanged', () => {
    const unionMock = turf.union as jest.MockedFunction<typeof turf.union>;
    unionMock.mockImplementationOnce(() => {
      throw new Error('turf union exploded');
    });

    const outlooks: OutlookData = {
      tornado: new Map([['30%', [makeFeature('t1')]]]),
      wind: new Map(),
      hail: new Map(),
      categorical: new Map(),
    };
    const result = processDay12OutlooksToCategorical(outlooks);
    expect(result.length).toBeGreaterThan(0);
  });

  test('hatching intersection failure throws instead of discarding prior geometry', () => {
    const outlooks: OutlookData = {
      tornado: new Map(),
      wind: new Map([
        ['30%', [makeSquare('wind-prob', 0)]],
        ['CIG1', [makeSquare('wind-hatch', 0)]],
      ]),
      hail: new Map(),
      categorical: new Map(),
    };

    const intersectMock = turf.intersect as jest.MockedFunction<typeof turf.intersect>;
    intersectMock.mockImplementationOnce(() => {
      throw new Error('turf intersect exploded');
    });
    intersectMock.mockImplementationOnce(() => {
      throw new Error('turf intersect exploded');
    });

    expect(() => processDay12OutlooksToCategorical(outlooks)).toThrow(CategoricalDerivationError);
    expect(() => processDay12OutlooksToCategorical(outlooks)).toThrow(/intersection failed/i);
  });

  test('fully covered CIG blanket emits no uncovered CIG0 piece', () => {
    const outlooks: OutlookData = {
      tornado: new Map(),
      wind: new Map([
        ['30%', [makeSquare('wind-prob', 0)]],
        ['CIG1', [makeSquare('wind-hatch', 0)]],
      ]),
      hail: new Map(),
      categorical: new Map(),
    };

    const result = processDay12OutlooksToCategorical(outlooks);
    expect(result.some((feature) => feature.properties?.probability === 'CIG0')).toBe(false);
    expect(result.length).toBeGreaterThan(0);
  });

  test('Turf difference failure throws a CategoricalDerivationError', () => {
    const outlooks: OutlookData = {
      tornado: new Map(),
      wind: new Map([
        ['30%', [makeSquare('wind-prob', 0)]],
        ['CIG1', [makeSquare('wind-hatch', 0.5)]],
      ]),
      hail: new Map(),
      categorical: new Map(),
    };

    const differenceMock = turf.difference as jest.MockedFunction<typeof turf.difference>;
    differenceMock.mockImplementationOnce(() => {
      throw new Error('turf difference exploded');
    });

    expect(() => processDay12OutlooksToCategorical(outlooks)).toThrow(
      expect.objectContaining({ name: 'CategoricalDerivationError', message: expect.stringMatching(/intersection failed/i) }),
    );
  });

  test('non-finite coordinates fail loudly with CategoricalDerivationError', () => {
    const badFeature: Feature<Polygon> = {
      type: 'Feature',
      id: 'bad',
      geometry: {
        type: 'Polygon',
        coordinates: [[[0, 0], [NaN, 0], [1, 1], [0, 1], [0, 0]]],
      },
      properties: {},
    };

    const outlooks: OutlookData = {
      tornado: new Map([['30%', [badFeature]]]),
      wind: new Map(),
      hail: new Map(),
      categorical: new Map(),
    };

    expect(() => processDay12OutlooksToCategorical(outlooks)).toThrow(CategoricalDerivationError);
    expect(() => processDay12OutlooksToCategorical(outlooks)).toThrow(/non-finite/i);
  });

  test('successful derivation covers exactly the input area for a single probability', () => {
    const outlooks: OutlookData = {
      tornado: new Map([['30%', [makeSquare('t1', 0, 2), makeSquare('t2', 3, 2)]]]),
      wind: new Map(),
      hail: new Map(),
      categorical: new Map(),
    };

    const result = processDay12OutlooksToCategorical(outlooks);
    const inputArea = turf.area(turf.featureCollection([makeSquare('t1', 0, 2), makeSquare('t2', 3, 2)]));
    const outputUnion = turf.union(turf.featureCollection(result as Feature<Polygon>[])) as GeoJSON.Feature;
    const outputArea = turf.area(outputUnion);
    expect(outputArea).toBeGreaterThan(0);
    expect(outputArea).toBeCloseTo(inputArea, 6);
  });

  test('derivation failure preserves the last known-good categorical result and sets an error', async () => {
    const store = createStore();
    type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
    const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
    render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));

    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-2', 3) }));
    });

    await waitFor(() => {
      expect(getCategoricalFeatures(store).length).toBeGreaterThan(0);
    });

    const unionMock = turf.union as jest.MockedFunction<typeof turf.union>;
    unionMock.mockImplementationOnce(() => {
      throw new Error('turf union exploded');
    });
    unionMock.mockImplementationOnce(() => {
      throw new Error('turf union exploded');
    });

    act(() => {
      store.dispatch(updateFeature({ feature: makeProbabilisticFeature('feature-1', 5) }));
    });

    await waitFor(() => {
      expect(store.getState().forecast.autoCategoricalError).toMatch(/union/i);
    });

    expect(getCategoricalFeatures(store).length).toBeGreaterThan(0);
  });

  test('successful derivation clears a previous error', async () => {
    const store = createStore();
    type ProviderProps = { store: ReturnType<typeof createStore>; children?: React.ReactNode };
    const ProviderComponent = Provider as unknown as React.ComponentType<ProviderProps>;
    render(React.createElement(ProviderComponent, { store }, React.createElement(HookHarness)));

    act(() => {
      store.dispatch(addFeature({ feature: makeProbabilisticFeature('feature-1', 0) }));
    });

    await waitFor(() => {
      expect(getCategoricalFeatures(store).length).toBeGreaterThan(0);
    });

    act(() => {
      store.dispatch(updateFeature({ feature: makeProbabilisticFeature('feature-1', 3) }));
    });

    await waitFor(() => {
      expect((getCategoricalFeatures(store)[0].geometry as Polygon).coordinates[0][0]).toEqual([3, 3]);
    });

    expect(store.getState().forecast.autoCategoricalError).toBeNull();
  });
});
