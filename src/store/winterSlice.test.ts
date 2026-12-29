import reducer, {
  updateWinterLayer,
  addWinterArea,
  addWinterCategory,
  addWinterLayer,
  addWinterTimelineEntry,
  addWinterWindow,
  removeWinterArea,
  removeWinterCategory,
  removeWinterLayer,
  removeWinterTimelineEntry,
  removeWinterWindow,
  renameWinterLayer,
  reorderWinterLayer,
  redoWinterEdit,
  replaceWinterForecast,
  resetWinterForecast,
  setWinterAmountUnit,
  changeWinterAmountUnit,
  setWinterAreas,
  setWinterDiscussion,
  setWinterLayerThresholds,
  setWinterLayerVisibility,
  setWinterLayers,
  setWinterTimelineEntries,
  setWinterWindows,
  selectWinterCanRedo,
  selectWinterCanUndo,
  selectWinterAreasForLayer,
  selectWinterCategories,
  selectWinterForecast,
  selectWinterLayerById,
  undoWinterEdit,
  updateWinterArea,
  updateWinterCategory,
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
    expect(selectWinterForecast({ winter: reducer(undefined, { type: 'init' }) })).toEqual(createInitialWinterForecast());
  });

  test('adds windows, layers, areas, and timeline entries without mutating the previous state', () => {
    const initial = reducer(undefined, { type: 'init' });
    let next = reducer(initial, addWinterWindow(windowEntry));
    next = reducer(next, addWinterLayer(layer));
    next = reducer(next, addWinterArea(area));
    next = reducer(next, addWinterTimelineEntry(timelineEntry));

    expect(initial.forecast).toEqual(createInitialWinterForecast());
    expect(next.forecast.windows).toEqual([windowEntry]);
    expect(next.forecast.layers).toEqual([layer]);
    expect(next.forecast.areas).toEqual([area]);
    expect(next.forecast.timeline).toEqual([timelineEntry]);
  });

  test('ignores a second entry with an existing ID and updates by ID', () => {
    const withWindow = reducer(undefined, addWinterWindow(windowEntry));
    const duplicate = reducer(withWindow, addWinterWindow({ ...windowEntry, name: 'Copy' }));
    expect(duplicate.forecast.windows).toEqual([windowEntry]);

    const renamed = { ...windowEntry, name: 'Sunday event' };
    expect(reducer(duplicate, updateWinterWindow(renamed)).forecast.windows).toEqual([renamed]);
    expect(reducer(duplicate, updateWinterWindow({ ...windowEntry, id: 'missing' })).forecast.windows).toEqual([windowEntry]);
  });

  test('undoes a window delete together with the areas and timeline links it removed', () => {
    let state = reducer(undefined, addWinterLayer(layer));
    state = reducer(state, addWinterWindow(windowEntry));
    state = reducer(state, addWinterArea({ ...area, windowId: 'window-1' }));
    state = reducer(state, addWinterTimelineEntry(timelineEntry));
    const beforeDelete = state.forecast;

    state = reducer(state, removeWinterWindow('window-1'));
    expect(state.forecast.windows).toEqual([]);

    state = reducer(state, undoWinterEdit());
    expect(state.forecast.windows).toEqual(beforeDelete.windows);
    expect(state.forecast.areas).toEqual(beforeDelete.areas);
    expect(state.forecast.timeline).toEqual(beforeDelete.timeline);
  });

  test('a window edit joins undo history and a no-op edit does not', () => {
    let state = reducer(undefined, addWinterWindow(windowEntry));
    const past = state.past.length;
    state = reducer(state, updateWinterWindow(windowEntry));
    expect(state.past).toHaveLength(past);
    state = reducer(state, updateWinterWindow({ ...windowEntry, name: 'Renamed' }));
    expect(state.past).toHaveLength(past + 1);
    state = reducer(state, undoWinterEdit());
    expect(state.forecast.windows[0].name).toBe(windowEntry.name);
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

    expect(next.forecast.windows).toEqual([]);
    expect(next.forecast.layers).toEqual([]);
    expect(next.forecast.areas).toEqual([]);
    expect(next.forecast.timeline).toEqual([]);
  });

  test('sets the discussion and the amount unit', () => {
    let next = reducer(undefined, setWinterDiscussion('Snow spreads from west to east overnight.'));
    next = reducer(next, setWinterAmountUnit('centimeters'));

    expect(next.forecast.discussion).toBe('Snow spreads from west to east overnight.');
    expect(next.forecast.amountUnit).toBe('centimeters');
  });

  test('replaces the whole forecast and resets to the initial one', () => {
    const forecast = { ...createInitialWinterForecast(), discussion: 'Loaded forecast.' };
    const replaced = reducer(undefined, replaceWinterForecast(forecast));
    expect(replaced.forecast).toEqual(forecast);
    expect(reducer(replaced, resetWinterForecast()).forecast).toEqual(createInitialWinterForecast());
  });

  test('edits layer order, visibility, categories, thresholds, and area geometry', () => {
    const second = { ...layer, id: 'layer-2', name: 'Ice' };
    let state = reducer(undefined, addWinterLayer(layer));
    state = reducer(state, addWinterLayer(second));
    state = reducer(state, renameWinterLayer({ layerId: 'layer-1', name: 'Snow totals' }));
    state = reducer(state, reorderWinterLayer({ layerId: 'layer-2', toIndex: 0 }));
    state = reducer(state, setWinterLayerVisibility({ layerId: 'layer-1', visible: false }));
    state = reducer(state, addWinterCategory({ layerId: 'layer-1', category: { id: 'cat-3', label: 'Custom', color: '#123456', minAmount: -3, maxAmount: 400 } }));
    state = reducer(state, updateWinterCategory({ layerId: 'layer-1', categoryId: 'cat-3', changes: { label: 'Updated', color: '#abcdef', minAmount: 10, maxAmount: 2 } }));
    state = reducer(state, setWinterLayerThresholds({ layerId: 'layer-1', thresholds: [-5, 140] }));
    state = reducer(state, addWinterArea(area));
    const changedArea = { ...area, geometry: { type: 'Polygon' as const, coordinates: [[[-98, 34], [-96, 34], [-96, 36], [-98, 34]]] } };
    state = reducer(state, updateWinterArea(changedArea));
    state = reducer(state, removeWinterCategory({ layerId: 'layer-1', categoryId: 'cat-3' }));

    expect(state.forecast.layers.map((entry) => entry.id)).toEqual(['layer-2', 'layer-1']);
    expect(state.forecast.layers[1]).toMatchObject({ name: 'Snow totals', visible: false, thresholds: [-5, 140] });
    expect(state.forecast.layers[1].categories).toEqual(layer.categories);
    expect(state.forecast.areas[0].geometry).toEqual(changedArea.geometry);
    expect(selectWinterLayerById({ winter: state }, 'layer-1')?.name).toBe('Snow totals');
    expect(selectWinterCategories({ winter: state }, 'layer-1')).toEqual(layer.categories);
    expect(selectWinterAreasForLayer({ winter: state }, 'layer-1')).toEqual([changedArea]);
  });

  test('undoes and redoes edits, and drops redo history after a new edit', () => {
    let state = reducer(undefined, addWinterLayer(layer));
    state = reducer(state, renameWinterLayer({ layerId: 'layer-1', name: 'Updated' }));
    expect(state.forecast.layers[0].name).toBe('Updated');
    expect(selectWinterCanUndo({ winter: state })).toBe(true);
    state = reducer(state, undoWinterEdit());
    expect(state.forecast.layers[0].name).toBe(layer.name);
    expect(selectWinterCanRedo({ winter: state })).toBe(true);
    state = reducer(state, redoWinterEdit());
    expect(state.forecast.layers[0].name).toBe('Updated');
    state = reducer(state, undoWinterEdit());
    state = reducer(state, setWinterLayerVisibility({ layerId: 'layer-1', visible: false }));
    expect(selectWinterCanRedo({ winter: state })).toBe(false);
    expect(state.forecast.layers[0].visible).toBe(false);
  });

  test('undo steps back over window and timeline edits but leaves discussion and unit edits intact', () => {
    let state = reducer(undefined, addWinterLayer(layer));
    state = reducer(state, addWinterArea(area));
    state = reducer(state, setWinterWindows([windowEntry]));
    state = reducer(state, setWinterTimelineEntries([timelineEntry]));
    state = reducer(state, setWinterDiscussion('Updated after drawing.'));
    state = reducer(state, setWinterAmountUnit('centimeters'));

    state = reducer(state, undoWinterEdit());

    expect(state.forecast.layers).toEqual([layer]);
    expect(state.forecast.areas).toEqual([area]);
    expect(state.forecast.windows).toEqual([windowEntry]);
    expect(state.forecast.timeline).toEqual([]);
    expect(state.forecast.discussion).toBe('Updated after drawing.');
    expect(state.forecast.amountUnit).toBe('centimeters');

    state = reducer(state, setWinterDiscussion('Edited again after undo.'));
    state = reducer(state, redoWinterEdit());
    expect(state.forecast.layers).toEqual([layer]);
    expect(state.forecast.areas).toEqual([area]);
    expect(state.forecast.windows).toEqual([windowEntry]);
    expect(state.forecast.timeline).toEqual([timelineEntry]);
    expect(state.forecast.discussion).toBe('Edited again after undo.');
    expect(state.forecast.amountUnit).toBe('centimeters');
  });

  test('clears all layers when setWinterLayers receives an empty list', () => {
    const withLayer = reducer(undefined, addWinterLayer(layer));
    const cleared = reducer(withLayer, setWinterLayers([]));
    expect(cleared.forecast.layers).toEqual([]);
  });

  test('does not clear redo when bulk setters receive their current collections', () => {
    let state = reducer(undefined, addWinterLayer(layer));
    state = reducer(state, addWinterArea(area));
    state = reducer(state, undoWinterEdit());
    expect(selectWinterCanRedo({ winter: state })).toBe(true);

    const currentLayers = state.forecast.layers;
    state = reducer(state, setWinterLayers(currentLayers));
    expect(selectWinterCanRedo({ winter: state })).toBe(true);

    const currentAreas = state.forecast.areas;
    state = reducer(state, setWinterAreas(currentAreas));
    expect(selectWinterCanRedo({ winter: state })).toBe(true);
  });

  test('keeps derived selector results stable when their inputs do not change', () => {
    let state = reducer(undefined, addWinterLayer(layer));
    state = reducer(state, addWinterArea(area));
    const root = { winter: state };

    expect(selectWinterAreasForLayer(root, 'layer-1')).toBe(selectWinterAreasForLayer(root, 'layer-1'));
    expect(selectWinterCategories(root, 'missing-layer')).toBe(selectWinterCategories(root, 'missing-layer'));
  });

  test('does not add history for identical threshold values', () => {
    let state = reducer(undefined, addWinterLayer(layer));
    state = reducer(state, addWinterArea(area));
    state = reducer(state, undoWinterEdit());
    const historyLength = state.past.length;
    state = reducer(state, setWinterLayerThresholds({ layerId: 'layer-1', thresholds: layer.thresholds }));
    expect(state.past).toHaveLength(historyLength);
    expect(selectWinterCanRedo({ winter: state })).toBe(true);
  });

  test('ignores undefined category updates', () => {
    const initial = reducer(undefined, addWinterLayer(layer));
    const updated = reducer(initial, updateWinterCategory({ layerId: 'layer-1', categoryId: 'cat-1', changes: { label: undefined } }));
    expect(updated.forecast.layers[0].categories[0]).toEqual(layer.categories[0]);
  });

  test('does not add history for updates that change nothing', () => {
    let state = reducer(undefined, addWinterLayer(layer));
    state = reducer(state, addWinterArea(area));
    state = reducer(state, addWinterArea({ ...area, id: 'area-2' }));
    state = reducer(state, undoWinterEdit());
    for (const action of [
      updateWinterLayer({ ...layer }),
      updateWinterArea({ ...area }),
      updateWinterCategory({ layerId: 'layer-1', categoryId: 'cat-1', changes: { label: layer.categories[0].label } }),
    ]) {
      const next = reducer(state, action);
      expect(next.past).toHaveLength(state.past.length);
      expect(selectWinterCanRedo({ winter: next })).toBe(true);
    }
  });

  test('undo and redo of a unit change restore the unit with its converted layers', () => {
    let state = reducer(undefined, addWinterLayer(layer));
    state = reducer(state, changeWinterAmountUnit({ amountUnit: 'centimeters', layers: [{ ...layer, categories: [] }] }));
    expect(state.forecast.amountUnit).toBe('centimeters');

    state = reducer(state, undoWinterEdit());
    expect(state.forecast.amountUnit).toBe('inches');
    expect(state.forecast.layers).toEqual([layer]);

    state = reducer(state, redoWinterEdit());
    expect(state.forecast.amountUnit).toBe('centimeters');
    expect(state.forecast.layers).toEqual([{ ...layer, categories: [] }]);
  });
});
