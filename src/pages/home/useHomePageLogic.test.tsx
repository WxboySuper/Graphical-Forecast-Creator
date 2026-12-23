/**
 * Home-page logic test boundary: this suite verifies recent-cycle loading,
 * restore/delete actions, route decisions, and user-facing state transitions
 * exposed by the home-page orchestration hook.
 */
import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import forecastReducer, { type SavedCycle } from '../../store/forecastSlice';
import useHomePageLogic from './useHomePageLogic';
import { resetAutoSaveVersionGuard } from '../../hooks/autoSaveVersionGuard';

const mockNavigate = jest.fn();
const mockAddToast = jest.fn();
const mockHandleFileSelect = jest.fn();
const mockHandleOpenFilePicker = jest.fn();
const mockHandleSave = jest.fn();

jest.mock('react-router', () => ({
  ...jest.requireActual('react-router'),
  useNavigate: () => mockNavigate,
  useOutletContext: () => ({ addToast: mockAddToast }),
}));

jest.mock('../../auth/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../../hooks/useFileLoader', () => ({
  createFileHandlers: jest.fn(() => ({
    fileInputRef: { current: null },
    handleFileSelect: mockHandleFileSelect,
    handleOpenFilePicker: mockHandleOpenFilePicker,
    handleSave: mockHandleSave,
  })),
}));

const mockUseAuth = jest.requireMock('../../auth/AuthProvider').useAuth as jest.Mock;
const mockCreateFileHandlers = jest.requireMock('../../hooks/useFileLoader').createFileHandlers as jest.Mock;

const buildStore = (overrides?: Partial<ReturnType<typeof forecastReducer>>) => {
  const forecastState = { ...forecastReducer(undefined, { type: '@@INIT' }), ...(overrides ?? {}) };

  return configureStore({
    reducer: { forecast: forecastReducer },
    preloadedState: { forecast: forecastState },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ serializableCheck: false, immutableCheck: false }),
  });
};

const wrapper = (store: ReturnType<typeof buildStore>) => ({ children }: { children: React.ReactNode }) =>
  <Provider store={store}>{children}</Provider>;

describe('useHomePageLogic', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseAuth.mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_in',
      user: { uid: 'user-1' },
    });
    localStorage.clear();
    resetAutoSaveVersionGuard();
  });

  afterEach(() => {
    localStorage.clear();
  });

  test('returns signed-in home state and handles quick-start, history, and cycle loading', () => {
    const savedCycleForecast = forecastReducer(undefined, { type: '@@INIT' }).forecastCycle;
    const savedCycles: SavedCycle[] = [
      {
        id: 'cycle-1',
        timestamp: '2026-03-27T12:00:00Z',
        cycleDate: '2026-03-27',
        label: 'Day 1',
        forecastCycle: {
          ...savedCycleForecast,
          currentDay: 8,
          cycleDate: '2026-03-27',
        },
        stats: { forecastDays: 1, totalOutlooks: 1, totalFeatures: 1 },
        workflowMetadata: {
          id: 'WF-severe-day1-2026-03-27',
          workflowId: 'severe-day1',
          cycleDate: '2026-03-27',
          status: 'in-progress',
          outlookVersions: [{ version: 1, status: 'in-progress', createdAt: '2026-03-27T12:00:00Z' }],
          createdAt: '2026-03-27T12:00:00Z',
          updatedAt: '2026-03-27T12:00:00Z',
        },
      },
    ];

    const store = buildStore({
      forecastCycle: {
        ...forecastReducer(undefined, { type: '@@INIT' }).forecastCycle,
        currentDay: 2,
        cycleDate: '2026-03-27',
      },
      savedCycles,
      isSaved: false,
    });

    const { result } = renderHook(() => useHomePageLogic(), { wrapper: wrapper(store) });

    expect(result.current.variant).toBe('signed_in');
    expect(result.current.formattedDate).toBeTruthy();
    expect(result.current.stats.savedCyclesCount).toBe(1);

    act(() => {
      result.current.handleOpenHistoryModal();
    });
    expect(result.current.showHistoryModal).toBe(true);

    act(() => {
      result.current.handleCloseHistoryModal();
    });
    expect(result.current.showHistoryModal).toBe(false);

    act(() => {
      localStorage.setItem('forecastData:user-user-1', JSON.stringify({ stale: true }));
      result.current.handleQuickStartClick({ currentTarget: { dataset: { day: '5' } } } as React.MouseEvent<HTMLButtonElement>);
    });
    expect(mockNavigate).toHaveBeenCalledWith('/forecast/severe');
    expect(store.getState().forecast.forecastCycle.currentDay).toBe(5);
    expect(localStorage.getItem('forecastData:user-user-1')).toBeNull();

    act(() => {
      result.current.handleLoadRecentCycleClick({ currentTarget: { dataset: { cycleId: 'cycle-1' } } } as React.MouseEvent<HTMLButtonElement>);
    });
    expect(mockAddToast).toHaveBeenCalledWith('Cycle loaded from history', 'success');
    expect(store.getState().forecast.forecastCycle.currentDay).toBe(8);
    expect(store.getState().forecast.workflowMetadata?.workflowId).toBe('severe-day1');
    expect(store.getState().forecast.isWorkflowActive).toBe(true);

    act(() => {
      result.current.handleNewCycle();
    });

    act(() => {
      result.current.handleConfirmNewCycle();
    });
    expect(mockAddToast).toHaveBeenCalledWith('Started new forecast cycle', 'success');
    expect(store.getState().forecast.forecastCycle.currentDay).toBe(1);
    expect(result.current.confirmNewCycle).toBe(false);

    act(() => {
      result.current.handleCancelNewCycle();
    });
    expect(result.current.confirmNewCycle).toBe(false);
  });

  test('starts a new cycle immediately when the workspace is already saved', () => {
    const store = buildStore({ isSaved: true });
    localStorage.setItem('forecastData:user-user-1', JSON.stringify({ stale: true }));

    const { result } = renderHook(() => useHomePageLogic(), { wrapper: wrapper(store) });

    act(() => {
      result.current.handleNewCycle();
    });

    expect(store.getState().forecast.isSaved).toBe(false);
    expect(mockAddToast).toHaveBeenCalledWith('Started new forecast cycle', 'success');
    expect(result.current.confirmNewCycle).toBe(false);
    expect(mockHandleSave).toHaveBeenCalledTimes(0);
    expect(localStorage.getItem('forecastData:user-user-1')).toBeNull();
  });

  test('exposes only active-workspace cycles to Home', () => {
    const initialState = forecastReducer(undefined, { type: '@@INIT' });
    const severeCycle: SavedCycle = {
      id: 'severe-cycle',
      timestamp: '2026-03-27T12:00:00Z',
      cycleDate: '2026-03-27',
      forecastCycle: initialState.forecastCycle,
      stats: { forecastDays: 1, totalOutlooks: 1, totalFeatures: 1 },
      workspaceId: 'severe',
    };
    const customCycle: SavedCycle = {
      ...severeCycle,
      id: 'custom-cycle',
      label: 'Custom cycle',
      workspaceId: 'custom',
    };
    const store = buildStore({ workspaceId: 'custom', savedCycles: [severeCycle, customCycle] });

    const { result } = renderHook(() => useHomePageLogic(), { wrapper: wrapper(store) });

    expect(result.current.savedCycles.map((cycle) => cycle.id)).toEqual(['custom-cycle']);
  });

  test('quick-start navigates to the active workspace route', () => {
    const store = buildStore({ workspaceId: 'custom' });
    const { result } = renderHook(() => useHomePageLogic(), { wrapper: wrapper(store) });
    const button = document.createElement('button');
    button.dataset.day = '2';

    act(() => {
      result.current.handleQuickStartClick({ currentTarget: button } as unknown as React.MouseEvent<HTMLButtonElement>);
    });

    expect(mockNavigate).toHaveBeenCalledWith('/forecast/custom');
  });

  test.each([
    ['quick-start', (result: { current: ReturnType<typeof useHomePageLogic> }) => {
      const button = document.createElement('button');
      button.dataset.day = '2';
      result.current.handleQuickStartClick({ currentTarget: button } as unknown as React.MouseEvent<HTMLButtonElement>);
    }],
    ['workflow start', (result: { current: ReturnType<typeof useHomePageLogic> }) => {
      result.current.handleStartWorkflow({ id: 'severe-day1', label: 'Day 1', groupings: ['day1'] });
    }],
  ])('%s falls back to the exposed workspace when the persisted one is not exposed', (_name, run) => {
    const store = buildStore({ workspaceId: 'tropical', isSaved: true });
    const { result } = renderHook(() => useHomePageLogic(), { wrapper: wrapper(store) });

    act(() => run(result));

    expect(mockNavigate).toHaveBeenCalledWith('/forecast/severe');
    // Redux must already be on the fallback so the destination route does not reset the new work.
    expect(store.getState().forecast.workspaceId).toBe('severe');
  });

  test('ignores malformed quick-start and recent-cycle clicks', () => {
    const store = buildStore({
      savedCycles: [
        {
          id: 'cycle-1',
          timestamp: '2026-03-27T12:00:00Z',
          cycleDate: '2026-03-27',
          label: 'Day 1',
          forecastCycle: forecastReducer(undefined, { type: '@@INIT' }).forecastCycle,
          stats: { forecastDays: 1, totalOutlooks: 1, totalFeatures: 1 },
        },
      ],
    });

    const { result } = renderHook(() => useHomePageLogic(), { wrapper: wrapper(store) });

    act(() => {
      result.current.handleQuickStartClick({ currentTarget: { dataset: { day: 'not-a-number' } } } as React.MouseEvent<HTMLButtonElement>);
      result.current.handleLoadRecentCycleClick({ currentTarget: { dataset: {} } } as React.MouseEvent<HTMLButtonElement>);
      result.current.handleLoadRecentCycleClick({ currentTarget: { dataset: { cycleId: 'missing' } } } as React.MouseEvent<HTMLButtonElement>);
    });

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockAddToast).not.toHaveBeenCalled();
  });

  test('threads the active map view, workflow metadata, and workspace into the save path', () => {
    const initial = forecastReducer(undefined, { type: '@@INIT' });
    const workflowMetadata = {
      id: 'WF-severe-2026-03-27',
      workflowId: 'severe-day1',
      cycleDate: '2026-03-27',
      status: 'in-progress',
      outlookVersions: [{ version: 1, status: 'in-progress', createdAt: '2026-03-27T12:00:00Z' }],
      createdAt: '2026-03-27T12:00:00Z',
      updatedAt: '2026-03-27T12:00:00Z',
    } as never;
    const store = buildStore({
      workspaceId: 'custom',
      currentMapView: { center: [11, 22], zoom: 5 },
      workflowMetadata,
      isWorkflowActive: true,
    });

    renderHook(() => useHomePageLogic(), { wrapper: wrapper(store) });

    expect(mockCreateFileHandlers).toHaveBeenCalledWith(expect.objectContaining({
      cycleMetadata: expect.objectContaining({ id: 'WF-severe-2026-03-27' }),
      mapView: { center: [11, 22], zoom: 5 },
      workspaceId: 'custom',
      forecastCycle: expect.objectContaining({ cycleDate: initial.forecastCycle.cycleDate }),
    }));
  });
});
