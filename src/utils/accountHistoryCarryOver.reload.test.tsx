import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import type { ReactNode } from 'react';
import forecast from '../store/forecastSlice';
import { getCycleHistoryStorageKey, useCycleHistoryPersistence } from './cycleHistoryPersistence';
import { carryOverAccountHistory } from './accountHistoryCarryOver';

test('saved cycles show up without a reload once history is carried over', () => {
  localStorage.clear();
  const saved = { id: 'c1', timestamp: '2026-05-01T12:00:00.000Z', cycleDate: '2026-05-01', forecastCycle: { days: {}, currentDay: 1, cycleDate: '2026-05-01' } };
  localStorage.setItem(getCycleHistoryStorageKey('old'), JSON.stringify({ cycles: [saved] }));
  const store = configureStore({ reducer: { forecast }, middleware: (defaults) => defaults({ serializableCheck: false }) });
  const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
  renderHook(() => useCycleHistoryPersistence('new'), { wrapper });
  expect(store.getState().forecast.savedCycles).toHaveLength(0);

  act(() => carryOverAccountHistory('old', 'new'));

  expect(store.getState().forecast.savedCycles.map((cycle) => cycle.id)).toEqual(['c1']);
});
