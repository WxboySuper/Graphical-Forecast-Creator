// @codescene(disable:"Code Duplication")
import { act, renderHook } from '@testing-library/react';
import { useWinterForecast } from './useWinterForecast';
import { WINTER_STORAGE_KEY, saveWinterDoc } from './winterPersistence';
import { createExampleDoc, isEmptyDoc } from './winterModel';
import type { WinterArea } from './winterTypes';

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
    const { result } = renderHook(() => useWinterForecast());
    expect(isEmptyDoc(result.current.doc)).toBe(true);

    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Great Lakes storm' }));
    });
    expect(result.current.saveStatus).toBe('saving');
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(result.current.saveStatus).toBe('saved');
    expect(JSON.parse(window.localStorage.getItem(WINTER_STORAGE_KEY) ?? '{}').title).toBe('Great Lakes storm');
  });

  it('flushes pending edits before unmount and pagehide', () => {
    const { result, unmount } = renderHook(() => useWinterForecast());
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Flush on exit' }));
    });
    unmount();
    expect(JSON.parse(window.localStorage.getItem(WINTER_STORAGE_KEY) ?? '{}').title).toBe('Flush on exit');
  });

  it('shows a save error if the pagehide flush fails', () => {
    const { result } = renderHook(() => useWinterForecast());
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Exit save fails' }));
    });
    const originalSetItem = Storage.prototype.setItem;
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (this === window.localStorage) throw new Error('quota');
      originalSetItem.call(this, key, value);
    });
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(result.current.saveStatus).toBe('error');
    setItem.mockRestore();
  });

  it('reports a failed local save instead of claiming success', () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const { result } = renderHook(() => useWinterForecast());
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Storage full' }));
    });
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(result.current.saveStatus).toBe('error');
    setItem.mockRestore();
  });

  it('restores the account-scoped draft and resets state when the account changes', () => {
    saveWinterDoc({ ...createExampleDoc(), title: 'Account A draft' }, 'user-a');
    const { result, rerender } = renderHook(
      ({ userId }: { userId: string }) => useWinterForecast(userId),
      { initialProps: { userId: 'user-a' } },
    );
    expect(result.current.doc.title).toBe('Account A draft');
    rerender({ userId: 'user-b' });
    expect(result.current.doc.title).toBe('');
    expect(result.current.doc.windows).toHaveLength(0);
  });

  it('reports a failed flush when switching accounts instead of claiming the new draft saved', () => {
    saveWinterDoc({ ...createExampleDoc(), title: 'Account A draft' }, 'user-a');
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const { result, rerender } = renderHook(
      ({ userId }: { userId: string }) => useWinterForecast(userId),
      { initialProps: { userId: 'user-a' } },
    );
    act(() => {
      result.current.updateDoc((previous) => ({ ...previous, title: 'Unsaved edit' }));
    });
    rerender({ userId: 'user-b' });
    expect(result.current.saveStatus).toBe('error');
    expect(result.current.doc.windows).toHaveLength(0);
    setItem.mockRestore();
  });

  it('restores a category needed by an undone area', () => {
    const { result } = renderHook(() => useWinterForecast());
    act(() => {
      result.current.replaceDoc(createExampleDoc());
    });
    act(() => {
      result.current.commitAreas((areas) => areas.filter((area) => area.categoryId !== 'c1'));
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
    expect(result.current.doc.areas.some((area) => area.categoryId === 'c1')).toBe(true);
    expect(result.current.doc.layers.find((layer) => layer.id === 'l1')?.categories.some((category) => category.id === 'c1')).toBe(true);
  });

  it('restores a layer needed by an undone area', () => {
    const { result } = renderHook(() => useWinterForecast());
    act(() => {
      result.current.replaceDoc(createExampleDoc());
    });
    act(() => {
      result.current.commitAreas((areas) => areas.filter((area) => area.layerId !== 'l2'));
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
    expect(result.current.doc.areas.some((area) => area.layerId === 'l2')).toBe(true);
  });

  it('restores a saved forecast and resets history when replacing the document', () => {
    const saved = createExampleDoc();
    window.localStorage.setItem(WINTER_STORAGE_KEY, JSON.stringify(saved));
    const { result } = renderHook(() => useWinterForecast());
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

  it('undoes, redoes, and coalesces area edits with the same key', () => {
    const { result } = renderHook(() => useWinterForecast());
    act(() => {
      result.current.replaceDoc(createExampleDoc());
    });
    const initialCount = result.current.doc.areas.length;

    act(() => {
      result.current.commitAreas((areas) => [...areas, area('p-one')]);
    });
    expect(result.current.doc.areas).toHaveLength(initialCount + 1);
    expect(result.current.canUndo).toBe(true);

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
      result.current.commitAreas((areas) => areas.map((item, index) => (index === 0 ? { ...item, categoryId: 'c2' } : item)), 'edit-1');
      result.current.commitAreas((areas) => areas.map((item, index) => (index === 0 ? { ...item, categoryId: 'c3' } : item)), 'edit-1');
    });
    act(() => {
      result.current.undo();
    });
    expect(result.current.doc.areas[0].categoryId).not.toBe('c3');
  });

  it('clears selection when the selected area is removed', () => {
    const { result } = renderHook(() => useWinterForecast());
    act(() => {
      result.current.replaceDoc(createExampleDoc());
    });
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
});
