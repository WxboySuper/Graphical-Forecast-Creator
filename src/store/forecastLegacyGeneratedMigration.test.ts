/**
 * Legacy generated categorical areas (derivedFrom 'auto-generated') must become
 * ordinary content when a cycle enters the store on a day with no probabilistic
 * source. Each load path is covered, because each one can bring such areas in.
 */
import type { Feature, Polygon } from 'geojson';
import type { DayType, ForecastCycle, OutlookData } from '../types/outlooks';
import { createEmptyOutlook, INITIAL_TIMESTAMP } from './forecastStateFactory';
import reducer, {
  copyFeaturesFromPrevious,
  importForecastCycle,
  importForecasts,
  loadCycleHistory,
  loadSavedCycle,
  resumeIncompleteCycle,
  restoreForecastCycle,
  setForecastDay,
  type ForecastState,
  type SavedCycle,
} from './forecastSlice';

const GENERATED = 'auto-generated';

const polygon = (id: string, properties: Record<string, unknown>): Feature<Polygon> => ({
  type: 'Feature',
  id,
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
  properties,
});

const generatedArea = (id: string) => polygon(id, { outlookType: 'categorical', probability: 'MRGL', derivedFrom: GENERATED });
const tornadoSource = (id: string) => polygon(id, { outlookType: 'tornado', probability: '30%', isSignificant: false });

const emptyCycle = (): ForecastCycle => reducer(undefined, { type: 'test/init' }).forecastCycle;

/**
 * A cycle with a generated MRGL area on each listed day. A day listed with
 * `source: true` also has a tornado polygon, so its generated area keeps the marker.
 */
const cycleWithGeneratedAreas = (
  days: Partial<Record<DayType, { areas: string[]; source?: boolean }>>,
  currentDay: DayType = 1,
): ForecastCycle => {
  const base = emptyCycle();
  const nextDays = { ...base.days };
  (Object.entries(days) as Array<[string, { areas: string[]; source?: boolean }]>).forEach(([key, spec]) => {
    const day = Number(key) as DayType;
    const dayData = base.days[day] ?? createEmptyOutlook(day, INITIAL_TIMESTAMP);
    nextDays[day] = {
      ...dayData,
      data: {
        ...dayData.data,
        tornado: spec.source ? new Map([['30%', [tornadoSource(`source-${day}`)]]]) : new Map(),
        wind: new Map(),
        hail: new Map(),
        totalSevere: new Map(),
        categorical: new Map([['MRGL', spec.areas.map(generatedArea)]]),
      },
    };
  });
  return { ...base, currentDay, days: nextDays };
};

const savedCycleOf = (forecastCycle: ForecastCycle): SavedCycle => ({
  id: 'saved-legacy',
  timestamp: '2026-12-01T12:00:00.000Z',
  cycleDate: '2026-12-01',
  label: 'Legacy',
  forecastCycle,
  stats: { forecastDays: 1, totalOutlooks: 1, totalFeatures: 1 },
});

/** Generated-marker values of the MRGL areas on a day, in order. */
const markers = (state: ForecastState, day: DayType) =>
  (state.forecastCycle.days[day]?.data.categorical?.get('MRGL') ?? []).map((feature) => feature.properties?.derivedFrom);

/** Each entry loads a cycle through one real store path and returns the resulting state. */
const loadPaths: Array<[string, (cycle: ForecastCycle) => ForecastState]> = [
  ['importForecastCycle (file import, cloud load, autosave import)', (cycle) => reducer(undefined, importForecastCycle(cycle))],
  ['restoreForecastCycle (autosave restore)', (cycle) => reducer(undefined, restoreForecastCycle(cycle))],
  ['loadSavedCycle (saved cycle)', (cycle) => {
    const history = reducer(undefined, loadCycleHistory([savedCycleOf(cycle)]));
    return reducer(history, loadSavedCycle('saved-legacy'));
  }],
  ['resumeIncompleteCycle (saved cycle resume)', (cycle) => {
    const history = reducer(undefined, loadCycleHistory([savedCycleOf(cycle)]));
    return reducer(history, resumeIncompleteCycle({ cycleId: 'saved-legacy' }));
  }],
];

describe('legacy generated categorical areas migrate when a cycle enters the store', () => {
  test.each(loadPaths)('%s makes areas on a day with no source ordinary content', (_name, load) => {
    const state = load(cycleWithGeneratedAreas({ 3: { areas: ['legacy-day3'] } }, 3));

    expect(markers(state, 3)).toEqual([undefined]);
  });

  test.each(loadPaths)('%s keeps the marker on a day that has a source', (_name, load) => {
    const state = load(cycleWithGeneratedAreas({ 1: { areas: ['derived-day1'], source: true } }, 1));

    expect(markers(state, 1)).toEqual([GENERATED]);
  });

  test('importForecasts (legacy outlook import) makes areas on a day with no source ordinary content', () => {
    let state = reducer(undefined, importForecastCycle(cycleWithGeneratedAreas({ 3: { areas: [] } }, 3)));
    const imported: OutlookData = {
      categorical: new Map([['MRGL', [generatedArea('legacy-import')]]]),
    };
    state = reducer(state, importForecasts(imported));

    expect(markers(state, 3)).toEqual([undefined]);
  });
});

describe('same-group copies of generated areas', () => {
  test('a generated area copied within the same day group becomes copied content', () => {
    const sourceCycle = cycleWithGeneratedAreas({ 2: { areas: ['gen-day2'], source: true } }, 2);
    let state = reducer(undefined, importForecastCycle(cycleWithGeneratedAreas({}, 1)));

    state = reducer(state, copyFeaturesFromPrevious({ sourceCycle, sourceDay: 2, targetDay: 1 }));

    expect(markers(state, 1)).toEqual(['copied']);
  });
});

describe('setForecastDay with migrated cycles', () => {
  test('a migrated day stays migrated after switching away and back', () => {
    let state = reducer(undefined, importForecastCycle(cycleWithGeneratedAreas({ 3: { areas: ['legacy-day3'] } }, 1)));
    state = reducer(state, setForecastDay(3));

    expect(markers(state, 3)).toEqual([undefined]);
  });
});
