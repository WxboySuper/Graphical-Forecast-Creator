import reducer, {
  addWinterArea,
  addWinterLayer,
  addWinterTimelineEntry,
  addWinterWindow,
  removeWinterArea,
  removeWinterLayer,
  removeWinterTimelineEntry,
  removeWinterWindow,
  replaceWinterForecast,
  resetWinterForecast,
  setWinterAmountUnit,
  setWinterDiscussion,
  updateWinterWindow,
} from './winterSlice';
import { createInitialWinterForecast } from '../types/winter';

const windowEntry = {
  id: 'window-1',
  name: 'Saturday night period',
  kind: 'period' as const,
  startsAt: '2026-12-12T18:00:00Z',
  endsAt: '2026-12-13T06:00:00Z',
};
const layer = {
  id: 'layer-1',
  windowId: 'window-1',
  name: 'Snow accumulation',
  precipitationType: 'snow' as const,
  displayMode: 'categorical' as const,
  categories: [
    { id: 'cat-1', label: '2 to 4 inches', color: '#7dd3fc', minAmount: 2, maxAmount: 4 },
    { id: 'cat-2', label: '4 inches and up', color: '#38bdf8', minAmount: 4, maxAmount: null },
  ],
  thresholds: [30, 50],
  visible: true,
};
const area = {
  id: 'area-1',
  layerId: 'layer-1',
  windowId: 'window-1',
  categoryId: 'cat-1',
  threshold: null,
  geometry: { type: 'Polygon' as const, coordinates: [[[-97, 35], [-96, 35], [-96, 36], [-97, 36], [-97, 35]]] },
  createdAt: '2026-12-12T12:00:00Z',
  updatedAt: '2026-12-12T12:00:00Z',
};
const timelineEntry = {
  id: 'entry-1',
  windowId: 'window-1',
  at: '2026-12-13T00:00:00Z',
  title: 'Changeover to sleet',
};

describe('winter slice', () => {
  test('starts from an empty forecast in inches', () => {
    expect(reducer(undefined, { type: 'init' })).toEqual(createInitialWinterForecast());
  });

  test('adds windows, layers, areas, and timeline entries without mutating the previous state', () => {
    const initial = reducer(undefined, { type: 'init' });
    let next = reducer(initial, addWinterWindow(windowEntry));
    next = reducer(next, addWinterLayer(layer));
    next = reducer(next, addWinterArea(area));
    next = reducer(next, addWinterTimelineEntry(timelineEntry));

    expect(initial).toEqual(createInitialWinterForecast());
    expect(next.windows).toEqual([windowEntry]);
    expect(next.layers).toEqual([layer]);
    expect(next.areas).toEqual([area]);
    expect(next.timeline).toEqual([timelineEntry]);
  });

  test('ignores a second entry with an existing ID and updates by ID', () => {
    const withWindow = reducer(undefined, addWinterWindow(windowEntry));
    const duplicate = reducer(withWindow, addWinterWindow({ ...windowEntry, name: 'Copy' }));
    expect(duplicate.windows).toEqual([windowEntry]);

    const renamed = { ...windowEntry, name: 'Sunday event' };
    expect(reducer(duplicate, updateWinterWindow(renamed)).windows).toEqual([renamed]);
    expect(reducer(duplicate, updateWinterWindow({ ...windowEntry, id: 'missing' })).windows).toEqual([windowEntry]);
  });

  test('removes entries by ID', () => {
    let next = reducer(undefined, addWinterWindow(windowEntry));
    next = reducer(next, addWinterLayer(layer));
    next = reducer(next, addWinterArea(area));
    next = reducer(next, addWinterTimelineEntry(timelineEntry));
    next = reducer(next, removeWinterWindow('window-1'));
    next = reducer(next, removeWinterLayer('layer-1'));
    next = reducer(next, removeWinterArea('area-1'));
    next = reducer(next, removeWinterTimelineEntry('entry-1'));

    expect(next.windows).toEqual([]);
    expect(next.layers).toEqual([]);
    expect(next.areas).toEqual([]);
    expect(next.timeline).toEqual([]);
  });

  test('sets the discussion and the amount unit', () => {
    let next = reducer(undefined, setWinterDiscussion('Snow spreads from west to east overnight.'));
    next = reducer(next, setWinterAmountUnit('centimeters'));

    expect(next.discussion).toBe('Snow spreads from west to east overnight.');
    expect(next.amountUnit).toBe('centimeters');
  });

  test('replaces the whole forecast and resets to the initial one', () => {
    const forecast = { ...createInitialWinterForecast(), discussion: 'Loaded forecast.' };
    const replaced = reducer(undefined, replaceWinterForecast(forecast));
    expect(replaced).toEqual(forecast);
    expect(reducer(replaced, resetWinterForecast())).toEqual(createInitialWinterForecast());
  });
});
