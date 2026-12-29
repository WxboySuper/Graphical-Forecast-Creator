import { createElement, type ComponentType, type ReactNode } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { act, render, renderHook } from '@testing-library/react';
import { useWinterForecast, type WinterForecastController } from './useWinterForecast';
import { isWinterAccountLoaded } from '../../../hooks/useWinterAutoSave';
import { WINTER_STORAGE_KEY, saveWinterDoc } from './winterPersistence';
import { convertDocAmounts, createExampleDoc, getCanvasShapes, isEmptyDoc } from './winterModel';
import { legacyDocToStoredForecast } from './winterReduxModel';
import type { WinterArea } from './winterTypes';
import { removeWindowFromDoc } from './winterWindowEdits';
import winterReducer, {
  selectWinterAreas,
  selectWinterCanRedo,
  selectWinterCanUndo,
  selectWinterForecast,
  selectWinterLayers,
  selectWinterTimelineEntries,
  selectWinterWindows,
} from '../../../store/winterSlice';
import { createInitialWinterForecast, type WinterArea as StoredArea, type WinterForecast, type WinterLayer as StoredLayer } from '../../../types/winter';
import {
  getWinterStorageKey as getEnvelopeStorageKey,
  loadWinterAutosave,
  saveWinterAutosave,
} from '../../../utils/winterPersistence';

const square = (): WinterArea['geometry'] => ({
  type: 'Polygon',
  coordinates: [[[-96, 42], [-95, 42], [-95, 43], [-96, 43], [-96, 42]]],
});

const area = (id: string): WinterArea => ({
  id,
  windowId: 'w1',
  layerId: 'l1',
  categoryId: 'c1',
  geometry: square(),
});

const sampleWithTitle = (title: string) => ({ ...createExampleDoc(), title });

const storedLayer = (overrides: Partial<StoredLayer> = {}): StoredLayer => ({
  id: 'l1',
  windowId: null,
  name: 'Snow',
  precipitationType: 'snow',
  displayMode: 'categorical',
  categories: [{ id: 'c1', label: 'Light', color: '#7dd3fc', minAmount: 0, maxAmount: 2 }],
  thresholds: [],
  visible: true,
  ...overrides,
});

const storedArea = (overrides: Partial<StoredArea> = {}): StoredArea => ({
  id: 'a1',
  layerId: 'l1',
  windowId: null,
  categoryId: 'c1',
  threshold: null,
  geometry: square(),
  createdAt: '2026-12-12T00:00:00.000Z',
  updatedAt: '2026-12-12T00:00:00.000Z',
  ...overrides,
});

const storedForecast = (overrides: Partial<WinterForecast> = {}): WinterForecast => ({
  ...createInitialWinterForecast(),
  ...overrides,
});

const createTestStore = () => configureStore({ reducer: { winter: winterReducer } });
const TestProvider = Provider as unknown as ComponentType<{ store: ReturnType<typeof createTestStore> }>;

const renderWinterHook = (initialProps: { userId?: string | null; enabled?: boolean } = {}) => {
  const store = createTestStore();
  const wrapper = ({ children }: { children: ReactNode }) => createElement(TestProvider, { store }, children);
  const hook = renderHook(
    (props: { userId?: string | null; enabled?: boolean }) => useWinterForecast(props.userId, props.enabled ?? true),
    { initialProps, wrapper },
  );
  return { ...hook, store };
};

/** Mounts one Probe per layout key, so switching the key remounts the hook in one commit like a layout switch. */
const mountLayouts = () => {
  const store = createTestStore();
  const seen: { current: WinterForecastController | null } = { current: null };
  const Probe = () => {
    seen.current = useWinterForecast(null, true);
    return null;
  };
  const tree = (layout: 'sidebar' | 'bottom') => createElement(TestProvider, { store }, createElement(Probe, { key: layout }));
  const view = render(tree('sidebar'));
  return { store, seen, switchTo: (layout: 'sidebar' | 'bottom') => view.rerender(tree(layout)) };
};

const renderSampleHook = () => {
  const hook = renderWinterHook();
  act(() => {
    hook.result.current.replaceDoc(createExampleDoc());
  });
  return hook;
};

const mockLocalStorageFailure = () => {
  const originalSetItem = Storage.prototype.setItem;
  return jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (this === window.localStorage) throw new Error('quota');
    originalSetItem.call(this, key, value);
  });
};

const editThenAdvance = (result: { current: ReturnType<typeof useWinterForecast> }, updater: (title: string) => string, title: string) => {
  act(() => {
    result.current.updateDoc((previous) => ({ ...previous, title: updater(title) }));
  });
  act(() => {
    jest.advanceTimersByTime(500);
  });
};

describe('useWinterForecast', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens empty on a first visit and autosaves edits locally', () => {
    const { result } = renderWinterHook();
    expect(isEmptyDoc(result.current.doc)).toBe(true);
    editThenAdvance(result, () => 'Great Lakes storm', 'Great Lakes storm');
    expect(result.current.saveStatus).toBe('saved');
    expect(JSON.parse(window.localStorage.getItem(WINTER_STORAGE_KEY) ?? '{}').title).toBe('Great Lakes storm');
  });

  it('flushes pending edits before unmount and pagehide', () => {
    const { result, unmount } = renderWinterHook();
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Flush on exit' }));
    });
    unmount();
    expect(JSON.parse(window.localStorage.getItem(WINTER_STORAGE_KEY) ?? '{}').title).toBe('Flush on exit');
  });

  it('shows a save error if the pagehide flush fails', () => {
    const { result } = renderWinterHook();
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Exit save fails' }));
    });
    const setItem = mockLocalStorageFailure();
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(result.current.saveStatus).toBe('error');
    setItem.mockRestore();
  });

  it('reports a failed local save instead of claiming success', () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const { result } = renderWinterHook();
    editThenAdvance(result, () => 'Storage full', 'Storage full');
    expect(result.current.saveStatus).toBe('error');
    setItem.mockRestore();
  });

  it('restores the account-scoped draft and resets state when the account changes', () => {
    saveWinterDoc(sampleWithTitle('Account A draft'), 'user-a');
    const { result, rerender } = renderWinterHook({ userId: 'user-a' });
    expect(result.current.doc.title).toBe('Account A draft');
    rerender({ userId: 'user-b' });
    expect(result.current.doc.title).toBe('');
    expect(result.current.doc.windows).toHaveLength(0);
  });

  it('reports a failed flush when switching accounts instead of claiming the new draft saved', () => {
    saveWinterDoc(sampleWithTitle('Account A draft'), 'user-a');
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const { result, rerender } = renderWinterHook({ userId: 'user-a' });
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Unsaved edit' }));
    });
    rerender({ userId: 'user-b' });
    expect(result.current.saveStatus).toBe('error');
    expect(result.current.doc.windows).toHaveLength(0);
    setItem.mockRestore();
  });

  it('restores a removed category and its areas through undo', () => {
    const { result } = renderSampleHook();
    act(() => {
      result.current.commitAreas((areas) => areas.filter((item) => item.categoryId !== 'c1'));
    });
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.map((layer) => layer.id === 'l1'
          ? { ...layer, categories: layer.categories.filter((category) => category.id !== 'c1') }
          : layer),
      }));
    });
    act(() => {
      result.current.undo();
    });
    expect(result.current.doc.layers.find((layer) => layer.id === 'l1')?.categories.some((category) => category.id === 'c1')).toBe(true);
    act(() => {
      result.current.undo();
    });
    expect(result.current.doc.areas.some((item) => item.categoryId === 'c1')).toBe(true);
  });

  it('restores a removed layer and its areas through undo', () => {
    const { result } = renderSampleHook();
    act(() => {
      result.current.commitAreas((areas) => areas.filter((item) => item.layerId !== 'l2'));
    });
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.filter((layer) => layer.id !== 'l2'),
      }));
    });
    act(() => {
      result.current.undo();
    });
    expect(result.current.doc.layers.some((layer) => layer.id === 'l2')).toBe(true);
    act(() => {
      result.current.undo();
    });
    expect(result.current.doc.areas.some((item) => item.layerId === 'l2')).toBe(true);
  });

  it('restores a deleted layer at its original position when undoing', () => {
    const { result } = renderSampleHook();
    const initialLayerIds = result.current.doc.layers.map((layer) => layer.id);
    act(() => {
      result.current.commitAreas((areas) => areas.filter((item) => item.layerId !== 'l2'));
    });
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.filter((layer) => layer.id !== 'l2'),
      }));
    });
    act(() => {
      result.current.undo();
      result.current.undo();
    });
    expect(result.current.doc.layers.map((layer) => layer.id)).toEqual(initialLayerIds);
  });

  it('clears redo after a layer edit following undo', () => {
    const { result } = renderSampleHook();
    act(() => {
      result.current.commitAreas((areas) => [...areas, area('p-redo')]);
    });
    act(() => {
      result.current.undo();
    });
    expect(result.current.canRedo).toBe(true);
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.map((layer) => (layer.id === 'l1' ? { ...layer, name: 'Renamed layer' } : layer)),
      }));
    });
    expect(result.current.canRedo).toBe(false);
    act(() => {
      result.current.redo();
    });
    expect(result.current.doc.areas.some((item) => item.id === 'p-redo')).toBe(false);
    expect(result.current.doc.layers.find((layer) => layer.id === 'l1')?.name).toBe('Renamed layer');
  });

  it('restores a saved forecast and resets history when replacing the document', () => {
    const saved = createExampleDoc();
    window.localStorage.setItem(WINTER_STORAGE_KEY, JSON.stringify(saved));
    const { result } = renderWinterHook();
    expect(result.current.doc.title).toBe(saved.title);
    act(() => {
      result.current.commitAreas((areas) => [...areas, area('new-area')]);
    });
    expect(result.current.canUndo).toBe(true);
    act(() => {
      result.current.replaceDoc(createExampleDoc());
    });
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });

  it('undoes and redoes area edits and clears redo after a new edit', () => {
    const { result } = renderSampleHook();
    const initialCount = result.current.doc.areas.length;
    act(() => {
      result.current.commitAreas((areas) => [...areas, area('p-one')]);
    });
    expect(result.current.doc.areas).toHaveLength(initialCount + 1);
    act(() => {
      result.current.undo();
    });
    expect(result.current.doc.areas).toHaveLength(initialCount);
    expect(result.current.canRedo).toBe(true);
    act(() => {
      result.current.redo();
    });
    expect(result.current.doc.areas).toHaveLength(initialCount + 1);
    act(() => {
      result.current.commitAreas((areas) => areas.map((item, index) => (index === 0 ? { ...item, categoryId: 'c2' } : item)));
    });
    act(() => {
      result.current.undo();
    });
    expect(result.current.doc.areas[0].categoryId).not.toBe('c2');
    expect(result.current.canRedo).toBe(true);
    act(() => {
      result.current.commitAreas((areas) => [...areas, area('p-two')]);
    });
    expect(result.current.canRedo).toBe(false);
  });

  it('clears selection when the selected area is removed', () => {
    const { result } = renderSampleHook();
    const firstId = result.current.doc.areas[0].id;
    act(() => {
      result.current.selectArea(firstId);
    });
    expect(result.current.selectedAreaId).toBe(firstId);
    act(() => {
      result.current.commitAreas((areas) => areas.filter((item) => item.id !== firstId));
    });
    expect(result.current.selectedAreaId).toBeNull();
  });

  it('writes layer, category, and area edits to the Winter slice and undoes them there', () => {
    const { result, store } = renderSampleHook();
    const originalLayer = result.current.doc.layers[0];
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.map((layer) => (layer.id === originalLayer.id
          ? { ...layer, name: 'Renamed layer' }
          : layer)),
      }));
    });
    expect(selectWinterLayers(store.getState()).find((layer) => layer.id === originalLayer.id)?.name).toBe('Renamed layer');
    expect(selectWinterCanUndo(store.getState())).toBe(true);
    act(() => {
      result.current.undo();
    });
    expect(selectWinterLayers(store.getState()).find((layer) => layer.id === originalLayer.id)?.name).toBe(originalLayer.name);
    act(() => {
      result.current.redo();
    });
    expect(selectWinterLayers(store.getState()).find((layer) => layer.id === originalLayer.id)?.name).toBe('Renamed layer');

    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.map((layer) => (layer.id === originalLayer.id
          ? { ...layer, categories: [...layer.categories, { id: 'c-new', label: 'Sleet', color: '#38bdf8', min: 0, max: 0.2 }] }
          : layer)),
      }));
    });
    const storedCategories = selectWinterLayers(store.getState()).find((layer) => layer.id === originalLayer.id)?.categories;
    expect(storedCategories?.find((category) => category.id === 'c-new')).toMatchObject({ label: 'Sleet', minAmount: 0, maxAmount: 0.2 });

    const before = result.current.doc.areas.length;
    act(() => {
      result.current.commitAreas((areas) => [...areas, area('slice-area')]);
    });
    expect(selectWinterAreas(store.getState()).some((item) => item.id === 'slice-area')).toBe(true);
    act(() => {
      result.current.undo();
    });
    expect(selectWinterAreas(store.getState()).some((item) => item.id === 'slice-area')).toBe(false);
    expect(result.current.doc.areas).toHaveLength(before);
  });

  it('does not add history for a no-op layer update', () => {
    const { result, store } = renderSampleHook();
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.map((layer) => ({ ...layer })),
      }));
    });
    expect(selectWinterCanUndo(store.getState())).toBe(false);
  });

  it('loads a legacy local draft into the Redux slice and migrates it to the envelope', () => {
    saveWinterDoc(sampleWithTitle('Legacy draft'));
    const { result, store } = renderWinterHook();
    expect(result.current.doc.title).toBe('Legacy draft');
    expect(selectWinterLayers(store.getState())).toHaveLength(createExampleDoc().layers.length);
    expect(selectWinterAreas(store.getState())).toHaveLength(createExampleDoc().areas.length);
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(localStorage.getItem(getEnvelopeStorageKey())).not.toBeNull();
    expect(loadWinterAutosave().layers).toHaveLength(createExampleDoc().layers.length);
  });

  it('keeps legacy editor selections aligned with stored envelope ids', () => {
    const sample = createExampleDoc();
    const forecast = {
      ...createInitialWinterForecast(),
      layers: sample.layers.map((layer) => ({
        id: layer.id,
        windowId: null,
        name: layer.name,
        precipitationType: layer.kind,
        displayMode: layer.mode,
        categories: layer.categories.map((category) => ({
          id: category.id,
          label: category.label,
          color: category.color,
          minAmount: category.min,
          maxAmount: category.max,
        })),
        thresholds: [],
        visible: layer.visible,
      })),
      areas: sample.areas.map((item) => ({
        id: item.id,
        layerId: item.layerId,
        windowId: item.windowId,
        categoryId: item.categoryId,
        threshold: null,
        geometry: item.geometry,
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      })),
    };
    saveWinterDoc(sample);
    saveWinterAutosave(forecast);
    const { result } = renderWinterHook();
    expect(result.current.doc.layers.some((layer) => layer.id === result.current.doc.activeLayerId)).toBe(true);
    expect(result.current.doc.activeWindowId).not.toBeNull();
    expect(result.current.doc.areas.filter((item) => item.windowId === result.current.doc.activeWindowId)).toHaveLength(
      sample.areas.filter((item) => item.windowId === sample.windows[0].id).length,
    );
  });

  it('loads a saved envelope forecast into the editor', () => {
    const forecast = {
      ...createInitialWinterForecast(),
      layers: [{
        id: 'l1',
        windowId: null,
        name: 'Envelope layer',
        precipitationType: 'snow' as const,
        displayMode: 'categorical' as const,
        categories: [{ id: 'c1', label: 'Light', color: '#7dd3fc', minAmount: 0, maxAmount: 2 }],
        thresholds: [],
        visible: true,
      }],
      areas: [{
        id: 'a1',
        layerId: 'l1',
        windowId: null,
        categoryId: 'c1',
        threshold: null,
        geometry: square(),
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      }],
    };
    saveWinterAutosave(forecast);
    const { result, store } = renderWinterHook();
    expect(result.current.doc.layers[0]?.name).toBe('Envelope layer');
    expect(result.current.doc.areas[0]?.id).toBe('a1');
    expect(selectWinterLayers(store.getState())).toHaveLength(1);
    expect(selectWinterAreas(store.getState())).toHaveLength(1);
  });

  it('loads an envelope layer whose id matches an Object prototype property', () => {
    saveWinterAutosave(storedForecast({ layers: [storedLayer({ id: 'toString', name: 'Prototype id layer' })] }));
    const { result } = renderWinterHook();
    expect(result.current.doc.layers[0]?.name).toBe('Prototype id layer');
  });

  it('keeps unlinked envelope areas visible with a null window link', () => {
    saveWinterAutosave(storedForecast({
      layers: [storedLayer()],
      areas: [storedArea({ id: 'unlinked', windowId: null })],
    }));
    const { result } = renderWinterHook();
    expect(result.current.doc.areas).toHaveLength(1);
    expect(result.current.doc.areas[0]?.windowId).toBeNull();
    expect(getCanvasShapes(result.current.doc, null).some((shape) => shape.areaId === 'unlinked')).toBe(true);
    expect(getCanvasShapes(result.current.doc, 'any-window').some((shape) => shape.areaId === 'unlinked')).toBe(true);
  });

  it('keeps exponent thresholds when layers map back after an unrelated edit', () => {
    saveWinterAutosave(storedForecast({ layers: [storedLayer({ thresholds: [1e-7] })] }));
    const { result, store } = renderWinterHook();
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Unrelated edit' }));
    });
    expect(selectWinterLayers(store.getState())[0]?.thresholds).toEqual([1e-7]);
  });

  it('parses leading-dot thresholds as decimals', () => {
    const sample = createExampleDoc();
    sample.layers[0] = { ...sample.layers[0], threshold: '.25 in' };
    saveWinterDoc(sample);
    const { store } = renderWinterHook();
    expect(selectWinterLayers(store.getState()).find((layer) => layer.id === sample.layers[0].id)?.thresholds).toEqual([0.25]);
  });

  it('keeps an open lower bound when only the category maximum changes', () => {
    saveWinterAutosave(storedForecast({
      layers: [storedLayer({
        categories: [{ id: 'c1', label: 'Light', color: '#7dd3fc', minAmount: null, maxAmount: 2 }],
      })],
    }));
    const { result, store } = renderWinterHook();
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.map((layer) => ({
          ...layer,
          categories: layer.categories.map((category) => ({ ...category, max: 4 })),
        })),
      }));
    });
    const category = selectWinterLayers(store.getState())[0]?.categories[0];
    expect(category?.minAmount).toBeNull();
    expect(category?.maxAmount).toBe(4);
  });

  it('keeps area order and history for a local-only edit with MultiPolygons', () => {
    const multiPolygon = {
      type: 'MultiPolygon' as const,
      coordinates: [[[[-96, 42], [-95, 42], [-95, 43], [-96, 43], [-96, 42]]]],
    };
    saveWinterAutosave(storedForecast({
      layers: [storedLayer()],
      areas: [storedArea({ id: 'multi', geometry: multiPolygon }), storedArea({ id: 'poly', geometry: square() })],
    }));
    const { result, store } = renderWinterHook();
    expect(result.current.doc.areas.map((area) => area.id)).toEqual(['poly']);
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Only a title' }));
    });
    expect(selectWinterCanUndo(store.getState())).toBe(false);
    expect(selectWinterAreas(store.getState()).map((area) => area.id)).toEqual(['multi', 'poly']);
  });

  it('leaves a rejected stored envelope untouched until a real edit', () => {
    saveWinterDoc(sampleWithTitle('Legacy draft'));
    const rejected = JSON.stringify({ schemaVersion: 2, workspaceId: 'winter', forecast: createInitialWinterForecast() });
    localStorage.setItem(getEnvelopeStorageKey(), rejected);
    const { result, store } = renderWinterHook();
    expect(result.current.doc.layers).toHaveLength(createExampleDoc().layers.length);
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(localStorage.getItem(getEnvelopeStorageKey())).toBe(rejected);
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(localStorage.getItem(getEnvelopeStorageKey())).toBe(rejected);
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.map((layer, index) => (index === 0 ? { ...layer, name: 'Edited after load' } : layer)),
      }));
    });
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(localStorage.getItem(getEnvelopeStorageKey())).not.toBe(rejected);
    expect(loadWinterAutosave().layers.some((layer) => layer.name === 'Edited after load')).toBe(true);
    expect(selectWinterLayers(store.getState()).some((layer) => layer.name === 'Edited after load')).toBe(true);
  });

  it('renders saved layers on the first render instead of flashing empty', () => {
    saveWinterDoc(sampleWithTitle('First paint'));
    const store = createTestStore();
    const seen: number[] = [];
    const Probe = () => {
      const { doc } = useWinterForecast();
      seen.push(doc.layers.length);
      return null;
    };
    render(createElement(TestProvider, { store }, createElement(Probe)));
    expect(seen[0]).toBe(createExampleDoc().layers.length);
  });

  it('loads newer legacy layers over an older envelope and refreshes the envelope', () => {
    const sample = createExampleDoc();
    const newerSample = {
      ...sample,
      layers: sample.layers.map((layer, index) => (index === 0 ? { ...layer, name: 'Legacy newer' } : layer)),
    };
    const olderSample = {
      ...sample,
      layers: sample.layers.map((layer, index) => (index === 0 ? { ...layer, name: 'Envelope older' } : layer)),
    };
    saveWinterDoc(newerSample);
    saveWinterAutosave(legacyDocToStoredForecast(olderSample, storedForecast()));
    const { result, store } = renderWinterHook();
    expect(result.current.doc.layers[0]?.name).toBe('Legacy newer');
    expect(selectWinterLayers(store.getState())[0]?.name).toBe('Legacy newer');
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(loadWinterAutosave().layers[0]?.name).toBe('Legacy newer');
  });

  it('keeps projected layers and areas stable when only local fields change', () => {
    const { result } = renderSampleHook();
    const areas = result.current.doc.areas;
    const layers = result.current.doc.layers;
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Title only' }));
    });
    expect(result.current.doc.areas).toBe(areas);
    expect(result.current.doc.layers).toBe(layers);
  });

  it('coalesces rapid area category edits with the same key', () => {
    const { result, store } = renderSampleHook();
    act(() => {
      result.current.commitAreas(
        (areas) => areas.map((item, index) => (index === 0 ? { ...item, categoryId: 'c2' } : item)),
        'first:category',
      );
      result.current.commitAreas(
        (areas) => areas.map((item, index) => (index === 0 ? { ...item, categoryId: 'c3' } : item)),
        'first:category',
      );
    });
    expect(selectWinterAreas(store.getState())[0]?.categoryId).toBe('c3');
    act(() => {
      result.current.undo();
    });
    expect(result.current.doc.areas[0]?.categoryId).toBe('c4');
  });

  it('updates the amount unit through the slice and keeps it across undo', () => {
    const { result, store } = renderSampleHook();
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, amountUnit: 'centimeters' }));
    });
    expect(result.current.doc.amountUnit).toBe('centimeters');
    expect(selectWinterForecast(store.getState()).amountUnit).toBe('centimeters');
    act(() => {
      result.current.commitAreas((areas) => [...areas, area('unit-area')]);
    });
    act(() => {
      result.current.undo();
    });
    expect(selectWinterForecast(store.getState()).amountUnit).toBe('centimeters');
  });

  it('undo and redo of a unit switch restore the converted threshold labels in one step', () => {
    const { result } = renderSampleHook();
    const thresholdOf = (id: string) => result.current.doc.layers.find((layer) => layer.id === id)?.threshold;
    expect(thresholdOf('l3')).toBe('6 in');
    act(() => {
      result.current.updateDoc((previous) => convertDocAmounts(previous, 'centimeters'));
    });
    expect(thresholdOf('l3')).toBe('15.24 cm');
    act(() => {
      result.current.undo();
    });
    expect(result.current.doc.amountUnit).toBe('inches');
    expect(thresholdOf('l3')).toBe('6 in');
    act(() => {
      result.current.redo();
    });
    expect(result.current.doc.amountUnit).toBe('centimeters');
    expect(thresholdOf('l3')).toBe('15.24 cm');
  });

  it('maps probabilistic layer thresholds and area probability values to the slice', () => {
    const { result, store } = renderSampleHook();
    act(() => {
      result.current.commitAreas((areas) => areas.map((item) => (item.id === 'p8' ? { ...item, threshold: 65 } : item)));
    });
    expect(selectWinterAreas(store.getState()).find((item) => item.id === 'p8')?.threshold).toBe(65);
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.map((layer) => (layer.id === 'l3' ? { ...layer, thresholds: [10, 50, 90] } : layer)),
      }));
    });
    expect(selectWinterLayers(store.getState()).find((layer) => layer.id === 'l3')?.thresholds).toEqual([10, 50, 90]);
  });

  it('restores a deleted probabilistic layer threshold label through undo', () => {
    const { result } = renderSampleHook();
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.map((layer) => (layer.id === 'l3' ? { ...layer, thresholds: [10, 50, 90] } : layer)),
      }));
    });
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.filter((layer) => layer.id !== 'l3'),
      }));
    });
    act(() => {
      result.current.undo();
    });
    const restored = result.current.doc.layers.find((layer) => layer.id === 'l3');
    expect(restored?.threshold).toBe('6 in');
    expect(restored?.thresholds).toEqual([10, 50, 90]);
  });

  it('keeps probability values out of a probabilistic layer amount threshold label', () => {
    saveWinterAutosave(storedForecast({
      layers: [storedLayer({ displayMode: 'probabilistic', thresholds: [10, 50, 90] })],
    }));
    const { result } = renderWinterHook();
    expect(result.current.doc.layers[0]?.threshold).toBe('');
  });

  it('writes windows and timeline entries to the slice while keeping free-text labels', () => {
    const { result, store } = renderSampleHook();
    const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    expect(selectWinterWindows(store.getState())).toHaveLength(3);
    expect(selectWinterTimelineEntries(store.getState())).toHaveLength(5);
    for (const window of selectWinterWindows(store.getState())) {
      expect(window.startsAt).toMatch(iso);
      expect(window.endsAt).toMatch(iso);
      expect(Date.parse(window.startsAt)).toBeLessThanOrEqual(Date.parse(window.endsAt));
    }
    expect(result.current.doc.windows[0]).toMatchObject({ starts: 'Thu Dec 17, 7:00 PM', ends: 'Fri Dec 18, 7:00 AM' });
    expect(result.current.doc.timeline[0]?.time).toBe('Thu 4:00 PM');

    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        windows: [...previous.windows, { id: 'w-free', name: 'Free form', type: 'period', starts: 'Before the game', ends: 'After the game' }],
      }));
    });
    const freeWindow = selectWinterWindows(store.getState()).find((window) => window.id === 'w-free');
    expect(freeWindow).toMatchObject({ name: 'Free form', kind: 'period' });
    expect(freeWindow?.startsAt).toMatch(iso);
    expect(freeWindow?.endsAt).toMatch(iso);
    expect(result.current.doc.windows.find((window) => window.id === 'w-free')).toMatchObject({
      starts: 'Before the game',
      ends: 'After the game',
    });

    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        timeline: [...previous.timeline, {
          id: 't-new', time: 'Sun 7:30 AM', title: 'Roads refreeze', note: 'Watch bridges', windowId: 'w-free',
        }],
      }));
    });
    const entry = selectWinterTimelineEntries(store.getState()).find((item) => item.id === 't-new');
    expect(entry).toMatchObject({ title: 'Roads refreeze', detail: 'Watch bridges', windowId: 'w-free' });
    expect(entry?.at).toMatch(iso);
    expect(result.current.doc.timeline.find((item) => item.id === 't-new')?.time).toBe('Sun 7:30 AM');
  });

  it('records window and timeline edits in the same undo history as drawing', () => {
    const { result, store } = renderSampleHook();
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        windows: [...previous.windows, { id: 'w-history', name: 'Late band', type: 'event', starts: 'Sun 9:00 PM', ends: '' }],
        timeline: [...previous.timeline, { id: 't-history', time: 'Sun 9:00 PM', title: 'Band exits', note: '', windowId: 'w-history' }],
      }));
    });
    expect(selectWinterCanUndo(store.getState())).toBe(true);
    act(() => {
      result.current.undo();
    });
    expect(selectWinterWindows(store.getState()).some((window) => window.id === 'w-history')).toBe(false);
    expect(selectWinterTimelineEntries(store.getState()).some((item) => item.id === 't-history')).toBe(false);
    act(() => {
      result.current.redo();
    });
    expect(selectWinterWindows(store.getState()).some((window) => window.id === 'w-history')).toBe(true);
    expect(selectWinterTimelineEntries(store.getState()).some((item) => item.id === 't-history')).toBe(true);
    expect(result.current.doc.windows.some((window) => window.id === 'w-history')).toBe(true);
    expect(result.current.doc.timeline.some((item) => item.id === 't-history')).toBe(true);
  });

  it('does not coalesce an area edit into an earlier area step after a window edit', () => {
    const { result, store } = renderSampleHook();
    const areaId = result.current.doc.areas[0].id;
    const categoryOf = () => result.current.doc.areas.find((item) => item.id === areaId)?.categoryId;
    const categories = result.current.doc.layers[0].categories.map((category) => category.id);
    const [first, second, third] = categories;
    act(() => {
      result.current.commitAreas((areas) => areas.map((item) => (item.id === areaId ? { ...item, categoryId: first } : item)), `${areaId}:category`);
    });
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        windows: previous.windows.map((window, index) => (index === 0 ? { ...window, name: 'Renamed in between' } : window)),
      }));
    });
    act(() => {
      result.current.commitAreas((areas) => areas.map((item) => (item.id === areaId ? { ...item, categoryId: third } : item)), `${areaId}:category`);
    });
    expect(categoryOf()).toBe(third);
    act(() => {
      result.current.undo();
    });
    // Undo reverts only the last step (the category change made after the window edit).
    expect(categoryOf()).toBe(first);
    expect(selectWinterWindows(store.getState())[0].name).toBe('Renamed in between');
    expect(second).toBeDefined();
  });

  it('undoes a window delete with its areas as one step', () => {
    const { result, store } = renderSampleHook();
    const windowId = result.current.doc.windows[0].id;
    const areaCount = result.current.doc.areas.filter((item) => item.windowId === windowId).length;
    expect(areaCount).toBeGreaterThan(0);
    const windowCount = result.current.doc.windows.length;
    act(() => {
      result.current.updateDoc((previous) => removeWindowFromDoc(previous, windowId));
    });
    expect(selectWinterWindows(store.getState())).toHaveLength(windowCount - 1);
    act(() => {
      result.current.undo();
    });
    expect(selectWinterWindows(store.getState())).toHaveLength(windowCount);
    expect(result.current.doc.areas.filter((item) => item.windowId === windowId)).toHaveLength(areaCount);
    expect(selectWinterCanRedo(store.getState())).toBe(true);
  });

  it('undo and redo of a window and timeline time edit restore the exact typed labels', () => {
    const { result, store } = renderSampleHook();
    const windowId = result.current.doc.windows[0].id;
    const entryId = result.current.doc.timeline[0].id;
    const storedWindowBefore = selectWinterWindows(store.getState())[0].startsAt;
    const storedEntryBefore = selectWinterTimelineEntries(store.getState())[0].at;
    // Same stored instants, different text: a label-only edit that still records a step.
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        windows: previous.windows.map((item) => (item.id === windowId ? { ...item, starts: 'Thu Dec 17 7pm' } : item)),
        timeline: previous.timeline.map((item) => (item.id === entryId ? { ...item, time: 'Thu 4pm' } : item)),
      }));
    });
    expect(selectWinterWindows(store.getState())[0].startsAt).toBe(storedWindowBefore);
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        windows: previous.windows.map((item) => (item.id === windowId ? { ...item, starts: 'Thu Dec 17, 8:00 PM' } : item)),
        timeline: previous.timeline.map((item) => (item.id === entryId ? { ...item, time: 'Thu 5pm' } : item)),
      }));
    });
    expect(selectWinterWindows(store.getState())[0].startsAt).not.toBe(storedWindowBefore);
    expect(selectWinterTimelineEntries(store.getState())[0].at).not.toBe(storedEntryBefore);

    act(() => {
      result.current.undo();
    });
    expect(selectWinterWindows(store.getState())[0].startsAt).toBe(storedWindowBefore);
    expect(selectWinterTimelineEntries(store.getState())[0].at).toBe(storedEntryBefore);
    expect(result.current.doc.windows[0].starts).toBe('Thu Dec 17 7pm');
    expect(result.current.doc.timeline[0].time).toBe('Thu 4pm');

    act(() => {
      result.current.redo();
    });
    expect(result.current.doc.windows[0].starts).toBe('Thu Dec 17, 8:00 PM');
    expect(result.current.doc.timeline[0].time).toBe('Thu 5pm');
  });

  it('records a label-only window time edit as one undo step', () => {
    const { result, store } = renderSampleHook();
    const windowId = result.current.doc.windows[0].id;
    const storedBefore = selectWinterWindows(store.getState());
    expect(selectWinterCanUndo(store.getState())).toBe(false);
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        windows: previous.windows.map((item) => (item.id === windowId ? { ...item, starts: 'Thu Dec 17 7pm' } : item)),
      }));
    });
    expect(selectWinterWindows(store.getState())).toEqual(storedBefore);
    expect(selectWinterCanUndo(store.getState())).toBe(true);
    act(() => {
      result.current.undo();
    });
    expect(result.current.doc.windows[0].starts).toBe('Thu Dec 17, 7:00 PM');
    expect(selectWinterCanUndo(store.getState())).toBe(false);
    expect(selectWinterCanRedo(store.getState())).toBe(true);
    act(() => {
      result.current.redo();
    });
    expect(result.current.doc.windows[0].starts).toBe('Thu Dec 17 7pm');
  });

  it('writes discussion edits to the slice and the envelope', () => {
    const { result, store } = renderWinterHook();
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, discussion: '<p>Ridge builds late</p>' }));
    });
    expect(selectWinterForecast(store.getState()).discussion).toBe('<p>Ridge builds late</p>');
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(loadWinterAutosave().discussion).toBe('<p>Ridge builds late</p>');
  });

  it('keeps an imported discussion longer than the envelope cap in the working copy', () => {
    const { result } = renderWinterHook();
    const longDiscussion = 'a'.repeat(50001);
    act(() => {
      result.current.replaceDoc({ ...createExampleDoc(), discussion: longDiscussion });
    });
    expect(result.current.doc.discussion).toBe(longDiscussion);
  });

  it('writes the title to the slice and envelope and keeps title and discussion out of drawing undo', () => {
    const { result, store } = renderWinterHook();
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Ice storm watch', discussion: '<p>Freezing rain</p>' }));
    });
    expect(selectWinterForecast(store.getState())).toMatchObject({ title: 'Ice storm watch', discussion: '<p>Freezing rain</p>' });
    act(() => {
      result.current.commitAreas((areas) => [...areas, area('p-undo-text')]);
    });
    act(() => {
      result.current.undo();
    });
    expect(result.current.doc.areas.some((item) => item.id === 'p-undo-text')).toBe(false);
    expect(result.current.doc.title).toBe('Ice storm watch');
    expect(result.current.doc.discussion).toBe('<p>Freezing rain</p>');
    expect(selectWinterForecast(store.getState()).title).toBe('Ice storm watch');
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(loadWinterAutosave()).toMatchObject({ title: 'Ice storm watch', discussion: '<p>Freezing rain</p>' });
  });

  it('loads an envelope saved before titles existed with an empty title', () => {
    const { title: _title, ...untitled } = storedForecast({ discussion: '<p>Older save</p>' });
    window.localStorage.setItem(getEnvelopeStorageKey(), JSON.stringify({ schemaVersion: 1, workspaceId: 'winter', forecast: untitled }));
    const { result, store } = renderWinterHook();
    expect(selectWinterForecast(store.getState()).title).toBe('');
    expect(result.current.doc.title).toBe('');
    expect(result.current.doc.discussion).toBe('<p>Older save</p>');
  });

  it('loads envelope title and discussion into the editor when no legacy draft exists', () => {
    saveWinterAutosave(storedForecast({ title: 'Envelope title', discussion: '<p>Envelope text</p>' }));
    const { result } = renderWinterHook();
    expect(result.current.doc.title).toBe('Envelope title');
    expect(result.current.doc.discussion).toBe('<p>Envelope text</p>');
  });

  it('keeps newer legacy title and discussion over an envelope with the same layout', () => {
    const sample = createExampleDoc();
    saveWinterAutosave(legacyDocToStoredForecast({ ...sample, title: 'Envelope title', discussion: '<p>Stale</p>' }, storedForecast()));
    saveWinterDoc({ ...sample, title: 'Legacy title', discussion: '<p>Newer legacy text</p>' });
    const { result, store } = renderWinterHook();
    expect(result.current.doc.title).toBe('Legacy title');
    expect(result.current.doc.discussion).toBe('<p>Newer legacy text</p>');
    expect(selectWinterForecast(store.getState())).toMatchObject({ title: 'Legacy title', discussion: '<p>Newer legacy text</p>' });
  });

  it('migrates legacy windows and timeline into the envelope and keeps newer legacy windows', () => {
    const sample = createExampleDoc();
    saveWinterDoc({ ...sample, windows: [...sample.windows, { id: 'w-extra', name: 'Late band', type: 'event', starts: 'Sun 9:00 PM', ends: '' }] });
    saveWinterAutosave(legacyDocToStoredForecast(sample, storedForecast()));
    const { result, store } = renderWinterHook();
    expect(result.current.doc.windows.some((window) => window.id === 'w-extra')).toBe(true);
    expect(selectWinterWindows(store.getState()).some((window) => window.id === 'w-extra')).toBe(true);
    expect(selectWinterTimelineEntries(store.getState())).toHaveLength(sample.timeline.length);
    expect(result.current.doc.windows[0]?.starts).toBe('Thu Dec 17, 7:00 PM');
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(loadWinterAutosave().windows.some((window) => window.id === 'w-extra')).toBe(true);
    expect(loadWinterAutosave().timeline).toHaveLength(sample.timeline.length);
  });

  it('loads envelope-only windows and timeline into the slice without rewriting their times', () => {
    const windows = [{
      id: 'w-env', name: 'Envelope window', kind: 'period' as const,
      startsAt: '2026-12-12T18:00:00Z', endsAt: '2026-12-13T06:00:00Z',
    }];
    const timeline = [{ id: 't-env', windowId: 'w-env', at: '2026-12-13T00:00:00Z', title: 'Sleet', detail: 'Watch bridges' }];
    saveWinterAutosave(storedForecast({ windows, timeline }));
    const { result, store } = renderWinterHook();
    expect(selectWinterWindows(store.getState())).toEqual(windows);
    expect(selectWinterTimelineEntries(store.getState())).toEqual(timeline);
    expect(result.current.doc.windows[0]).toMatchObject({ name: 'Envelope window', starts: windows[0].startsAt, ends: windows[0].endsAt });
    expect(result.current.doc.timeline[0]).toMatchObject({ time: timeline[0].at, title: 'Sleet', note: 'Watch bridges', windowId: 'w-env' });
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Unrelated title' }));
    });
    expect(selectWinterWindows(store.getState())).toEqual(windows);
    expect(selectWinterTimelineEntries(store.getState())).toEqual(timeline);
  });

  it('keeps a long envelope timeline note after a title edit and reload', () => {
    const longNote = 'n'.repeat(500);
    const timeline = [{
      id: 't-long', windowId: null, at: '2026-12-13T00:00:00Z', title: 'Long note', detail: longNote,
    }];
    saveWinterAutosave(storedForecast({ timeline }));
    const first = renderWinterHook();
    expect(first.result.current.doc.timeline[0]?.note).toBe(longNote);
    act(() => {
      first.result.current.updateDoc((previous) => ({ ...previous, title: 'Edited title' }));
    });
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(loadWinterAutosave().timeline[0]?.detail).toBe(longNote);
    first.unmount();
    const second = renderWinterHook();
    expect(second.result.current.doc.timeline[0]?.note).toBe(longNote);
    act(() => {
      second.result.current.updateDoc((previous) => ({ ...previous, title: 'Second edit' }));
    });
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(loadWinterAutosave().timeline[0]?.detail).toBe(longNote);
  });

  it('keeps areas on a deleted layer through reload', () => {
    const { result, unmount } = renderSampleHook();
    act(() => {
      result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.filter((layer) => layer.id !== 'l2'),
      }));
    });
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    const savedAreaIds = result.current.doc.areas.filter((area) => area.layerId === 'l2').map((area) => area.id);
    expect(savedAreaIds.length).toBeGreaterThan(0);
    unmount();
    const reloaded = renderWinterHook();
    expect(reloaded.result.current.doc.areas.filter((area) => area.layerId === 'l2').map((area) => area.id)).toEqual(savedAreaIds);
    expect(selectWinterAreas(reloaded.store.getState()).some((area) => area.layerId === 'l2')).toBe(true);
  });

  it('keeps drawing undo history when the other layout mounts the same forecast', () => {
    const store = createTestStore();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(TestProvider, { store }, children);
    const sidebar = renderHook(() => useWinterForecast(null, true), { wrapper });
    act(() => {
      sidebar.result.current.replaceDoc(createExampleDoc());
    });
    act(() => {
      sidebar.result.current.commitAreas((areas) => [...areas, area('p-layout')]);
    });
    expect(sidebar.result.current.canUndo).toBe(true);
    sidebar.unmount();

    const bottom = renderHook(() => useWinterForecast(null, true), { wrapper });
    expect(bottom.result.current.doc.areas.some((item) => item.id === 'p-layout')).toBe(true);
    expect(bottom.result.current.canUndo).toBe(true);
    act(() => {
      bottom.result.current.undo();
    });
    expect(bottom.result.current.doc.areas.some((item) => item.id === 'p-layout')).toBe(false);
  });

  it('keeps layer threshold overrides when undoing a layer delete across a layout switch', () => {
    const store = createTestStore();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(TestProvider, { store }, children);
    const sidebar = renderHook(() => useWinterForecast(null, true), { wrapper });
    act(() => {
      sidebar.result.current.replaceDoc(createExampleDoc());
    });
    const before = sidebar.result.current.doc.layers.find((layer) => layer.id === 'l3');
    expect(before?.thresholds).toBeDefined();
    act(() => {
      sidebar.result.current.updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.filter((layer) => layer.id !== 'l3'),
      }));
    });
    expect(sidebar.result.current.doc.layers.some((layer) => layer.id === 'l3')).toBe(false);
    sidebar.unmount();

    const bottom = renderHook(() => useWinterForecast(null, true), { wrapper });
    act(() => {
      bottom.result.current.undo();
    });
    const restored = bottom.result.current.doc.layers.find((layer) => layer.id === 'l3');
    expect(restored).toBeDefined();
    expect(restored?.thresholds).toEqual(before?.thresholds);
    expect(restored?.activeCategoryId).toBe(before?.activeCategoryId);
  });

  it('keeps the loaded mark while another layout is mounted when the forget timer runs', () => {
    const store = createTestStore();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(TestProvider, { store }, children);
    const sidebar = renderHook(() => useWinterForecast(null, true), { wrapper });
    act(() => {
      sidebar.result.current.replaceDoc(createExampleDoc());
    });
    sidebar.unmount();
    const bottom = renderHook(() => useWinterForecast(null, true), { wrapper });
    act(() => {
      jest.runOnlyPendingTimers();
    });
    expect(isWinterAccountLoaded(store, null)).toBe(true);
    expect(bottom.result.current.doc.layers.length).toBeGreaterThan(0);
  });

  it('keeps the live active window when the layout switches before the draft saves', () => {
    const store = createTestStore();
    const seen: { current: WinterForecastController | null } = { current: null };
    const Probe = ({ onResult }: { onResult: (controller: WinterForecastController) => void }) => {
      onResult(useWinterForecast(null, true));
      return null;
    };
    const tree = (layout: 'sidebar' | 'bottom') => createElement(
      TestProvider,
      { store },
      createElement(Probe, { key: layout, onResult: (controller: WinterForecastController) => { seen.current = controller; } }),
    );
    const view = render(tree('sidebar'));
    const windowId = createExampleDoc().windows[1].id;
    act(() => {
      seen.current!.replaceDoc(createExampleDoc());
    });
    expect(seen.current!.doc.activeWindowId).not.toBe(windowId);
    act(() => {
      seen.current!.setActiveWindowId(windowId);
    });
    expect(seen.current!.doc.activeWindowId).toBe(windowId);
    view.rerender(tree('bottom'));
    expect(seen.current!.doc.activeWindowId).toBe(windowId);
  });

  it('saves an edit made before a layout switch even when a rejected stored save is preserved', () => {
    saveWinterDoc(sampleWithTitle('Legacy draft'));
    const rejected = JSON.stringify({ schemaVersion: 2, workspaceId: 'winter', forecast: createInitialWinterForecast() });
    localStorage.setItem(getEnvelopeStorageKey(), rejected);
    const { seen, switchTo } = mountLayouts();
    act(() => {
      seen.current!.updateDoc((previous) => ({ ...previous, title: 'Edited before switch' }));
    });
    act(() => {
      switchTo('bottom');
    });
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    const envelope = JSON.parse(localStorage.getItem(getEnvelopeStorageKey()) ?? 'null');
    expect(envelope?.forecast?.title).toBe('Edited before switch');
  });

  it('does not overwrite a rejected stored save when the layout switches without an edit', () => {
    saveWinterDoc(sampleWithTitle('Legacy draft'));
    const rejected = JSON.stringify({ schemaVersion: 2, workspaceId: 'winter', forecast: createInitialWinterForecast() });
    localStorage.setItem(getEnvelopeStorageKey(), rejected);
    const { switchTo } = mountLayouts();
    act(() => {
      switchTo('bottom');
    });
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(localStorage.getItem(getEnvelopeStorageKey())).toBe(rejected);
  });

  it('reloads the saved draft when the Winter page is left and opened again', async () => {
    const store = createTestStore();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(TestProvider, { store }, children);
    const first = renderHook(() => useWinterForecast(null, true), { wrapper });
    act(() => {
      first.result.current.replaceDoc(createExampleDoc());
    });
    first.unmount();
    // The account mark is cleared after the layout commit, on a later task.
    act(() => {
      jest.runOnlyPendingTimers();
    });

    const savedTitle = 'Saved in another tab';
    saveWinterDoc({ ...createExampleDoc(), title: savedTitle }, null);
    saveWinterAutosave({ ...store.getState().winter.forecast, title: savedTitle }, null);
    const reopened = renderHook(() => useWinterForecast(null, true), { wrapper });
    expect(reopened.result.current.doc.title).toBe(savedTitle);
  });

  describe('keyboard undo and redo', () => {
    const pressKey = (init: KeyboardEventInit, target: EventTarget = window) => {
      act(() => {
        target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
      });
    };
    const drawArea = (result: ReturnType<typeof renderSampleHook>['result']) => {
      act(() => {
        result.current.commitAreas((areas) => [...areas, area('p-key')]);
      });
    };
    const hasDrawnArea = (result: ReturnType<typeof renderSampleHook>['result']) =>
      result.current.doc.areas.some((item) => item.id === 'p-key');

    it('undoes the last drawing edit with Ctrl+Z and Cmd+Z', () => {
      const { result } = renderSampleHook();
      drawArea(result);
      pressKey({ key: 'z', ctrlKey: true });
      expect(hasDrawnArea(result)).toBe(false);
      expect(result.current.canRedo).toBe(true);
      drawArea(result);
      pressKey({ key: 'Z', metaKey: true });
      expect(hasDrawnArea(result)).toBe(false);
    });

    it('redoes with Ctrl+Y and Ctrl+Shift+Z', () => {
      const { result } = renderSampleHook();
      drawArea(result);
      pressKey({ key: 'z', ctrlKey: true });
      expect(hasDrawnArea(result)).toBe(false);
      pressKey({ key: 'y', ctrlKey: true });
      expect(hasDrawnArea(result)).toBe(true);
      pressKey({ key: 'z', ctrlKey: true });
      pressKey({ key: 'Z', ctrlKey: true, shiftKey: true });
      expect(hasDrawnArea(result)).toBe(true);
    });

    it('leaves the shortcut to text fields and the discussion editor', () => {
      const { result } = renderSampleHook();
      drawArea(result);
      const input = document.createElement('input');
      const textarea = document.createElement('textarea');
      const editor = document.createElement('div');
      editor.setAttribute('contenteditable', 'true');
      document.body.append(input, textarea, editor);
      try {
        pressKey({ key: 'z', ctrlKey: true }, input);
        pressKey({ key: 'z', ctrlKey: true }, textarea);
        pressKey({ key: 'z', ctrlKey: true }, editor);
      } finally {
        input.remove();
        textarea.remove();
        editor.remove();
      }
      expect(hasDrawnArea(result)).toBe(true);
      expect(result.current.canUndo).toBe(true);
    });
  });
});
