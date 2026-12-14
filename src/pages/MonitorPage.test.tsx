/**
 * Monitor page tests. Cover the mocked workspace shell and SPC MCD reference-attribution rules.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router';
import MonitorPage, { buildMonitorReferenceAttributions } from './MonitorPage';
import type { MonitorReferenceLayerMeta } from '../monitor/referenceLayers';
import monitorReducer, { setMonitorMapView, setRadarSite } from '../store/monitorSlice';
import forecastReducer from '../store/forecastSlice';
import themeReducer from '../store/themeSlice';
import { DEFAULT_MONITOR_SETTINGS } from '../monitor/types';

const addToast = jest.fn();

jest.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({
    status: 'signed_out',
    syncedSettings: null,
    updateSyncedSettings: jest.fn(),
  }),
}));

jest.mock('../billing/EntitlementProvider', () => ({
  useEntitlement: () => ({ premiumActive: false }),
}));

jest.mock('../hooks/useCloudCycles', () => ({
  useCloudCycles: () => ({ cycles: [], loading: false, loadCycle: jest.fn() }),
}));

jest.mock('../monitor/useLiveWmsLayers', () => ({
  useLiveWmsLayers: () => ({
    radarDisplayTime: '2026-04-28T17:46:20Z',
    satelliteDisplayTime: undefined,
  }),
}));

jest.mock('../monitor/useMonitorStormReports', () => ({
  useMonitorStormReports: () => ({
    reports: [],
    loading: false,
    error: null,
    fetchedAt: null,
    totalCount: 0,
  }),
}));

jest.mock('../monitor/useMonitorNwsAlerts', () => ({
  useMonitorNwsAlerts: () => ({
    alertCollection: { type: 'FeatureCollection', features: [] },
    frameCount: 0,
    frameIndex: 0,
    loading: false,
    error: null,
    fetchedAt: null,
    polygonCount: 0,
  }),
}));

jest.mock('../monitor/useRadarSiteOptions', () => ({
  useRadarSiteOptions: () => ({
    sites: [{ id: 'KTLX', name: 'Oklahoma City', label: 'KTLX — Oklahoma City' }],
    loading: false,
    error: undefined,
  }),
}));

jest.mock('../monitor/components/MonitorMap', () => () => <div data-testid="monitor-map-stub" />);

// Stands in for a deploy that replaced the hashed mesoscale assets under a running tab.
jest.mock('../monitor/components/MonitorMesoscaleIntegration', () => {
  throw new Error('Unable to preload CSS for https://gfc.example.test/assets/MonitorMesoscaleIntegration-abc.css');
});

jest.mock('../monitor/wms', () => {
  const actual = jest.requireActual('../monitor/wms');
  return {
    ...actual,
    buildRadarLayerConfig: jest.fn(actual.buildRadarLayerConfig),
  };
});

const renderMonitorPage = () => {
  const store = configureStore({
    reducer: {
      monitor: monitorReducer,
      forecast: forecastReducer,
      theme: themeReducer,
    },
    preloadedState: {
      monitor: {
        ...DEFAULT_MONITOR_SETTINGS,
        radarMode: 'mrms-conus',
      },
    },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware({
      serializableCheck: false,
      immutableCheck: false,
    }),
  });

  const view = render(
    <Provider store={store}>
      <MemoryRouter initialEntries={['/monitor']}>
        <Routes>
          <Route
            path="/monitor"
            element={<Outlet context={{ addToast }} />}
          >
            <Route index element={<MonitorPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </Provider>
  );

  return { store, view };
};

/** Reads the mocked radar config builder so tests can count rebuilds. */
const radarConfigBuilder = (): jest.Mock =>
  (jest.requireMock('../monitor/wms') as { buildRadarLayerConfig: jest.Mock }).buildRadarLayerConfig;

describe('MonitorPage', () => {
  test('renders monitor workspace controls and map stub', () => {
    renderMonitorPage();

    expect(screen.getByRole('heading', { name: 'Monitor' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: /Monitor controls/i })).toBeInTheDocument();
    expect(screen.getByTestId('monitor-map-stub')).toBeInTheDocument();
    expect(screen.getByText(/SPC reports, and NWS alerts/i)).toBeInTheDocument();
  });

  test('reloads once instead of dropping the mesoscale panel when its assets are gone', async () => {
    renderMonitorPage();

    await waitFor(() => expect(sessionStorage.getItem('gfc-chunk-reload:monitor-mesoscale')).toBe('1'));
  });

  test('rebuilds the radar layer config only when radar inputs change', () => {
    const buildRadar = radarConfigBuilder();
    buildRadar.mockClear();
    const { store } = renderMonitorPage();

    const initialCalls = buildRadar.mock.calls.length;
    expect(initialCalls).toBeGreaterThan(0);

    act(() => {
      store.dispatch(setMonitorMapView({ center: [35.2, -97.4], zoom: 7 }));
    });
    expect(buildRadar).toHaveBeenCalledTimes(initialCalls);

    act(() => {
      store.dispatch(setRadarSite('KOUN'));
    });
    expect(buildRadar).toHaveBeenCalledTimes(initialCalls + 1);
  });

  test('shows reference attribution only for a loaded MCD collection', () => {
    const meta: MonitorReferenceLayerMeta = {
      status: 'loading',
      sourceName: 'NOAA/NWS Storm Prediction Center',
      sourceUrl: 'https://example.test/spc',
      attribution: 'NOAA/NWS/SPC',
      fetchedAt: null,
      validTime: null,
      itemCount: 0,
      error: null,
    };

    expect(buildMonitorReferenceAttributions({ enabled: true, meta, featureCount: 0 })).toEqual([]);
    expect(buildMonitorReferenceAttributions({
      enabled: true,
      meta: { ...meta, status: 'ready', validTime: '2026-08-10T15:00:00Z', itemCount: 1 },
      featureCount: 1,
    })).toEqual([expect.stringContaining('NOAA/NWS/SPC')]);
    expect(buildMonitorReferenceAttributions({
      enabled: true,
      meta: { ...meta, status: 'error', error: 'SPC unavailable' },
      featureCount: 1,
    })).toEqual([]);
  });
});
