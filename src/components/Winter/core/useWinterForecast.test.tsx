import { act, renderHook } from '@testing-library/react';
import { useWinterForecast } from './useWinterForecast';
import { WINTER_STORAGE_KEY } from './winterPersistence';

describe('useWinterForecast', () => {
  beforeEach(() => localStorage.clear());

  it('flushes a recent edit before a layout switch reads the next workspace', () => {
    const { result } = renderHook(() => useWinterForecast(null, true));
    act(() => {
      result.current.updateDoc((doc) => ({ ...doc, discussion: '<p>recent unsaved edit</p>' }));
      window.dispatchEvent(new Event('winter-layout-switch'));
    });

    expect(JSON.parse(localStorage.getItem(WINTER_STORAGE_KEY) ?? '{}').discussion).toBe('<p>recent unsaved edit</p>');
  });
});
