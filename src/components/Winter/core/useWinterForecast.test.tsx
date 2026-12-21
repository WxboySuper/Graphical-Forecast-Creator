import { createElement, type ComponentType, type ReactNode } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { act, renderHook } from '@testing-library/react';
import { useWinterForecast } from './useWinterForecast';
import { WINTER_STORAGE_KEY } from './winterPersistence';
import winterReducer from '../../../store/winterSlice';

describe('useWinterForecast', () => {
  beforeEach(() => localStorage.clear());

  it('flushes a recent edit before a layout switch reads the next workspace', () => {
    const store = configureStore({ reducer: { winter: winterReducer } });
    const TestProvider = Provider as unknown as ComponentType<{ store: typeof store }>;
    const wrapper = ({ children }: { children: ReactNode }) => createElement(TestProvider, { store }, children);
    const { result } = renderHook(() => useWinterForecast(null, true), { wrapper });
    act(() => {
      result.current.updateDoc((doc) => ({ ...doc, discussion: '<p>recent unsaved edit</p>' }));
      window.dispatchEvent(new Event('winter-layout-switch'));
    });

    expect(JSON.parse(localStorage.getItem(WINTER_STORAGE_KEY) ?? '{}').discussion).toBe('<p>recent unsaved edit</p>');
  });
});
