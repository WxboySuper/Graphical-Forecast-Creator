import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import type { PropsWithChildren } from 'react';
import { useUserMetrics } from '../../../metrics/useUserMetrics';
import { useAuth } from '../../../auth/AuthProvider';
import { loadForecastLedger } from '../../../utils/forecastLedger';
import { loadGradeCards } from '../../../utils/verificationV2/gradeHistory';
import { useYearInForecastingData } from './useYearInForecastingData';

jest.mock('../../../metrics/useUserMetrics', () => ({ useUserMetrics: jest.fn(() => ({ metrics: {}, loading: false, error: null })) }));
const mockCloudHistory = { entries: [] as unknown[], loading: false, failed: false };
jest.mock('./useCloudHistory', () => ({ useCloudHistory: () => mockCloudHistory }));

jest.mock('../../../auth/AuthProvider', () => ({ useAuth: jest.fn() }));
const mockCleared = { entries: [] as unknown[] };
jest.mock('../../../utils/forecastLedger', () => ({ loadForecastLedger: jest.fn(), clearedForecastEntries: () => mockCleared.entries }));
jest.mock('../../../utils/verificationV2/gradeHistory', () => ({
  accountScope: jest.fn(() => 'user:user-1'),
  loadGradeCards: jest.fn(() => []),
}));

const createWrapper = () => {
  const store = configureStore({
    reducer: (state = { forecast: { savedCycles: [] as unknown[] } }, action: { type: string }) =>
      action.type === 'test/history-changed'
        ? { forecast: { savedCycles: [...state.forecast.savedCycles] } }
        : state,
  });
  const wrapper = ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider>;
  return { store, wrapper };
};

describe('useYearInForecastingData', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useUserMetrics as jest.Mock).mockReturnValue({ metrics: {}, loading: false, error: null });
    (loadForecastLedger as jest.Mock).mockReturnValue([]);
    (loadGradeCards as jest.Mock).mockReturnValue([]);
    (useAuth as jest.Mock).mockReturnValue({ status: 'signed_out', user: null });
  });

  test('returns loading, not signed-out, while auth is still resolving', () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'loading', user: null });
    const { wrapper } = createWrapper();
    const { result } = renderHook(() => useYearInForecastingData(2026), { wrapper });

    expect(result.current).toEqual({ status: 'loading', data: null });
  });

  test('returns signed-out without reading either account history source', () => {
    const { wrapper } = createWrapper();
    const { result } = renderHook(() => useYearInForecastingData(2026), { wrapper });
    expect(result.current).toEqual({ status: 'signed-out', data: null });
    expect(loadForecastLedger).not.toHaveBeenCalled();
    expect(loadGradeCards).not.toHaveBeenCalled();
  });

  test('filters ledger records outside the shared retention window and returns empty state', () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'signed_in', user: { uid: 'user-1' } });
    (loadForecastLedger as jest.Mock).mockReturnValue([{
      date: '2026-02-01', workspaceId: 'severe', savedAt: '2024-01-01T00:00:00.000Z', days: { 1: { outlooks: 1, hazards: {} } },
    }]);
    const { wrapper } = createWrapper();
    const { result } = renderHook(() => useYearInForecastingData(2026), { wrapper });
    expect(result.current.status).toBe('empty');
    expect(result.current.data?.forecastCount).toBe(0);
  });

  test('refreshes a mounted hook when saved-cycle history changes', () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'signed_in', user: { uid: 'user-1' } });
    let currentLedger: unknown[] = [];
    (loadForecastLedger as jest.Mock).mockImplementation(() => currentLedger);
    const { store, wrapper } = createWrapper();
    const { result } = renderHook(() => useYearInForecastingData(2026), { wrapper });
    expect(result.current.status).toBe('empty');

    currentLedger = [{
      date: '2026-06-01', workspaceId: 'severe', savedAt: new Date().toISOString(),
      days: { 1: { outlooks: 1, hazards: { hail: [-97, 35] } } },
    }];
    act(() => store.dispatch({ type: 'test/history-changed' }));
    expect(result.current.status).toBe('ready');
    expect(result.current.data?.forecastCount).toBe(1);
  });

  test('treats grade-only years as ready history', () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'signed_in', user: { uid: 'user-1' } });
    (loadGradeCards as jest.Mock).mockReturnValue([{
      id: 'grade-1', createdAt: '2026-06-10T18:00:00.000Z', reportDate: '2026-06-10', formulaVersion: 'v1',
      grade: 82, letter: 'B', dataQuality: 'Good', productGrades: { hail: 82 }, sourceLabel: 'SPC', hasSnapshot: false,
    }]);
    const { wrapper } = createWrapper();
    const { result } = renderHook(() => useYearInForecastingData(2026), { wrapper });
    expect(result.current.status).toBe('ready');
    expect(result.current.data?.forecastCount).toBe(0);
    expect(result.current.data?.gradedForecasts).toBe(1);
  });
});

test('opens a personal recap from account totals on a new browser', () => {
  (useUserMetrics as jest.Mock).mockReturnValue({ metrics: { cloudCyclesSaved: 4 }, loading: false, error: null });
  (useAuth as jest.Mock).mockReturnValue({ status: 'signed_in', user: { uid: 'user-1' } });
  (loadForecastLedger as jest.Mock).mockReturnValue([]);
  (loadGradeCards as jest.Mock).mockReturnValue([]);
  const { wrapper } = createWrapper();
  const { result } = renderHook(() => useYearInForecastingData(2026), { wrapper });
  expect(result.current.status).toBe('ready');
});


test('unreadable sources do not masquerade as an empty account', () => {
  (useAuth as jest.Mock).mockReturnValue({ status: 'signed_in', user: { uid: 'user-1' } });
  (useUserMetrics as jest.Mock).mockReturnValue({ metrics: {}, loading: false, error: 'offline' });
  (loadForecastLedger as jest.Mock).mockReturnValue([]);
  (loadGradeCards as jest.Mock).mockReturnValue([]);
  const { wrapper } = createWrapper();
  expect(renderHook(() => useYearInForecastingData(2026), { wrapper }).result.current.status).toBe('error');
});

test('gives a cloud-only account its personal recap with no browser history', () => {
  (useAuth as jest.Mock).mockReturnValue({ status: 'signed_in', user: { uid: 'user-1' } });
  (useUserMetrics as jest.Mock).mockReturnValue({ metrics: {}, loading: false, error: null });
  (loadForecastLedger as jest.Mock).mockReturnValue([]);
  (loadGradeCards as jest.Mock).mockReturnValue([]);
  mockCloudHistory.entries = [{
    date: '2026-04-12', workspaceId: 'severe', savedAt: new Date().toISOString(),
    days: { 1: { outlooks: 1, hazards: { hail: [-97, 35] } } },
  }];
  const { wrapper } = createWrapper();
  const { result } = renderHook(() => useYearInForecastingData(2026), { wrapper });
  expect(result.current.status).toBe('ready');
  expect(result.current.data?.forecastCount).toBe(1);
  mockCloudHistory.entries = [];
});

test('keeps a newer cleared save from bringing back the older cloud copy', () => {
  (useAuth as jest.Mock).mockReturnValue({ status: 'signed_in', user: { uid: 'user-1' } });
  (useUserMetrics as jest.Mock).mockReturnValue({ metrics: {}, loading: false, error: null });
  (loadForecastLedger as jest.Mock).mockReturnValue([]);
  (loadGradeCards as jest.Mock).mockReturnValue([]);
  mockCloudHistory.entries = [{
    date: '2026-04-12', workspaceId: 'severe', savedAt: '2026-04-12T10:00:00.000Z',
    days: { 1: { outlooks: 1, hazards: { hail: [-97, 35] } } },
  }];
  mockCleared.entries = [{ date: '2026-04-12', workspaceId: 'severe', savedAt: '2026-04-13T10:00:00.000Z', days: {} }];
  const { wrapper } = createWrapper();
  const { result } = renderHook(() => useYearInForecastingData(2026), { wrapper });
  expect(result.current.status).toBe('empty');
  mockCloudHistory.entries = [];
  mockCleared.entries = [];
});
