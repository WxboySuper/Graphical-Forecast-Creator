/**
 * Cloud-load test boundary: opening a saved cycle must not write it back. Runs
 * the real page, cloud hooks, categorical derivation, and store, with only the
 * hosted service, account, and map mocked.
 */
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router';
import type { Feature } from 'geojson';
import ForecastPage from './ForecastPage';
import forecastReducer, { addFeature, applyAutoCategoricalSync } from '../store/forecastSlice';
import overlaysReducer from '../store/overlaysSlice';
import stormReportsReducer from '../store/stormReportsSlice';
import appModeReducer from '../store/appModeSlice';
import themeReducer from '../store/themeSlice';
import verificationReducer from '../store/verificationSlice';
import monitorReducer from '../store/monitorSlice';
import { processOutlooksToCategorical } from '../hooks/autoCategoricalProcessing';
import { serializeForecastWorkspace } from '../utils/forecastWorkspacePersistenceAdapter';
import { saveCloudCycle } from '../lib/cloudCyclesService';

const mockAuth = { user: { uid: 'user-1' } };
const mockEntitlement = { premiumActive: true };
const mockOutletContext = { addToast: jest.fn() };

jest.mock('../auth/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('../billing/EntitlementProvider', () => ({ useEntitlement: () => mockEntitlement }));
jest.mock('../lib/cloudCyclesService', () => ({
  saveCloudCycle: jest.fn(),
  loadCloudCycle: jest.fn(),
  deleteCloudCycle: jest.fn(),
  renameCloudCycle: jest.fn(),
  listCloudCycles: jest.fn(),
  subscribeToCloudCycles: jest.fn(() => jest.fn()),
}));
jest.mock('../components/Map/ForecastMap', () => {
  const { forwardRef } = jest.requireActual<typeof import('react')>('react');
  return { __esModule: true, default: forwardRef(() => <div />) };
});
jest.mock('../components/ForecastWorkspace/ForecastWorkspaceLayouts', () => ({
  ForecastTabbedToolbarLayout: () => <div />,
}));
jest.mock('../components/ForecastWorkspace/ForecastWorkspaceModals', () => () => null);
jest.mock('../utils/cycleHistoryPersistence', () => ({ useCycleHistoryPersistence: jest.fn() }));
jest.mock('react-router', () => ({
  ...jest.requireActual('react-router'),
  useOutletContext: () => mockOutletContext,
}));

const createStore = () => configureStore({
  reducer: {
    forecast: forecastReducer,
    overlays: overlaysReducer,
    stormReports: stormReportsReducer,
    appMode: appModeReducer,
    theme: themeReducer,
    verification: verificationReducer,
    monitor: monitorReducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false, immutableCheck: false }),
});

const tornado = (id: string, west: number) => addFeature({
  feature: {
    type: 'Feature',
    id,
    geometry: { type: 'Polygon', coordinates: [[[west, 35], [west + 2, 35], [west + 2, 37], [west, 35]]] },
    properties: { outlookType: 'tornado', probability: '10%', isSignificant: false },
  } as Feature,
});

/** Stages the handoff the Cloud Library writes for a saved cycle with derived categorical areas. */
const stageSavedCycle = () => {
  const source = createStore();
  source.dispatch(tornado('saved', -100));
  const outlooks = source.getState().forecast.forecastCycle.days[1]!.data;
  const categorical = new Map<string, Feature[]>();
  processOutlooksToCategorical(outlooks, 1).forEach((feature) => {
    categorical.set(String(feature.properties?.probability), [feature]);
  });
  expect(categorical.size).toBeGreaterThan(0);
  source.dispatch(applyAutoCategoricalSync({ map: categorical }));
  const payload = serializeForecastWorkspace('severe', source.getState().forecast.forecastCycle, { center: [39, -98], zoom: 4 });
  sessionStorage.setItem('cloudCyclePayload:severe:user-user-1', JSON.stringify(payload));
  sessionStorage.setItem('cloudCycleMeta:severe:user-user-1', JSON.stringify({ id: 'cycle-1', label: 'Saved cycle' }));
};

/** Returns the newest saved payload as text, for checking which edits it holds. */
const lastSavedPayload = () => JSON.stringify(jest.mocked(saveCloudCycle).mock.lastCall?.[0].payload);

/** Lets the categorical derivation settle and any debounced save fire. */
const runPastDebounce = async () => {
  for (let step = 0; step < 6; step += 1) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
  }
};

const openSavedCycle = () => {
  const store = createStore();
  const page = () => (
    <MemoryRouter>
      <Provider store={store}>
        <ForecastPage />
      </Provider>
    </MemoryRouter>
  );
  const view = render(page());
  return { store, rerender: () => view.rerender(page()) };
};

describe('opening a saved cloud cycle', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    mockEntitlement.premiumActive = true;
    jest.mocked(saveCloudCycle).mockResolvedValue({ success: true });
    stageSavedCycle();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not save it back when nothing was edited', async () => {
    openSavedCycle();

    await runPastDebounce();

    expect(saveCloudCycle).not.toHaveBeenCalled();
  });

  it('saves an edit made right after loading', async () => {
    const { store } = openSavedCycle();

    act(() => {
      store.dispatch(tornado('added', -90));
    });
    await runPastDebounce();

    expect(saveCloudCycle).toHaveBeenLastCalledWith(expect.objectContaining({ existingId: 'cycle-1' }));
    expect(lastSavedPayload()).toContain('added');
  });

  it('saves an edit made before Premium access resolves', async () => {
    mockEntitlement.premiumActive = false;
    const { store, rerender } = openSavedCycle();

    act(() => {
      store.dispatch(tornado('added', -90));
    });
    await runPastDebounce();
    expect(saveCloudCycle).not.toHaveBeenCalled();

    mockEntitlement.premiumActive = true;
    rerender();
    await runPastDebounce();

    expect(lastSavedPayload()).toContain('added');
  });
});
