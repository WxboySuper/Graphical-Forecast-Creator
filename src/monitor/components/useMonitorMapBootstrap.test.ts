/**
 * Unit tests for useMonitorMapBootstrap: verifies the OpenLayers map is created
 * with keyboardEventTarget bound to the viewport element.
 */
import { renderHook, waitFor } from '@testing-library/react';
import type { RefObject } from 'react';
import OLMap from 'ol/Map';
import { apply } from 'ol-mapbox-style';
import { getOpenFreeMapStyleSet } from '../../lib/openFreeMap';
import { useMonitorMapBootstrap } from './useMonitorMapBootstrap';
import { useMonitorMapRefs } from './monitorMapRefs';

const mockMapInstance = {
  on: jest.fn(),
  un: jest.fn(),
  addOverlay: jest.fn(),
  removeOverlay: jest.fn(),
  getTargetElement: jest.fn(() => null),
  setTarget: jest.fn(),
  getView: jest.fn(() => ({ getCenter: () => null, getZoom: () => 5 })),
};

jest.mock('ol/Map', () => jest.fn(() => mockMapInstance));
jest.mock('ol-mapbox-style', () => ({ apply: jest.fn(() => Promise.resolve()) }));
jest.mock('react-redux', () => ({ useDispatch: () => jest.fn() }));
jest.mock('../../lib/openFreeMap', () => ({
  getOpenFreeMapStyleSet: jest.fn(() => Promise.reject(new Error('offline'))),
}));
jest.mock('./monitorMapLayerUtils', () => ({
  ...jest.requireActual('./monitorMapLayerUtils'),
  loadUsStateOutlines: jest.fn(() => Promise.resolve()),
}));

describe('useMonitorMapBootstrap', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('binds keyboardEventTarget to the monitor map viewport element', () => {
    const target = document.createElement('div');
    const mapElementRef = { current: target } as RefObject<HTMLDivElement | null>;

    renderHook(() => {
      const refs = useMonitorMapRefs();
      useMonitorMapBootstrap({
        mapView: { center: [38.5, -96], zoom: 4 },
        darkMode: false,
        radarOpacity: 0.7,
        satelliteOpacity: 0.7,
        alertsOpacity: 1,
        mapElementRef,
        refs,
        onSelectAlert: jest.fn(),
      });
    });

    expect(OLMap).toHaveBeenCalledTimes(1);
    const mapOptions = jest.mocked(OLMap).mock.calls[0]?.[0];
    expect(mapOptions?.target).toBe(target);
    expect(mapOptions?.keyboardEventTarget).toBe(target);
  });

  it('loads the reference style without remote web fonts', async () => {
    jest.mocked(getOpenFreeMapStyleSet).mockResolvedValueOnce({ overlayStyle: 'overlay.json' } as never);

    renderHook(() => {
      const refs = useMonitorMapRefs();
      useMonitorMapBootstrap({
        mapView: { center: [38.5, -96], zoom: 4 },
        darkMode: false,
        radarOpacity: 0.7,
        satelliteOpacity: 0.7,
        alertsOpacity: 1,
        mapElementRef: { current: document.createElement('div') },
        refs,
        onSelectAlert: jest.fn(),
      });
    });

    await waitFor(() => expect(apply).toHaveBeenCalledWith(expect.anything(), 'overlay.json', { webfonts: false }));
  });
});
