/**
 * Ref-forwarding coverage for the converted OpenLayers verification map component.
 */
import { createRef } from 'react';
import { render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import OLMap from 'ol/Map';
import forecastReducer from '../../store/forecastSlice';
import overlaysReducer, { setBaseMapStyle } from '../../store/overlaysSlice';
import stormReportsReducer from '../../store/stormReportsSlice';
import verificationReducer from '../../store/verificationSlice';
import themeReducer from '../../store/themeSlice';
import type { MapAdapterHandle } from '../../maps/contracts';
import OpenLayersVerificationMap from './OpenLayersVerificationMap';

jest.mock('ol-mapbox-style', () => ({ apply: jest.fn() }));

describe('OpenLayersVerificationMap ref forwarding', () => {
  beforeAll(() => {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });

  it('exposes the imperative map handle through a regular ref prop', () => {
    const store = configureStore({
      reducer: {
        forecast: forecastReducer,
        overlays: overlaysReducer,
        stormReports: stormReportsReducer,
        verification: verificationReducer,
        theme: themeReducer,
      },
      middleware: (getDefaultMiddleware) =>
        getDefaultMiddleware({ serializableCheck: false }),
    });
    store.dispatch(setBaseMapStyle('esri-satellite'));
    const ref = createRef<MapAdapterHandle<OLMap>>();

    render(
      <Provider store={store}>
        <OpenLayersVerificationMap ref={ref} />
      </Provider>
    );

    expect(ref.current).not.toBeNull();
    expect(ref.current?.getEngine()).toBe('openlayers');
    expect(ref.current?.getMap()).toBeInstanceOf(OLMap);
    expect(ref.current?.getView()).toEqual({
      center: [39.8283, -98.5795],
      zoom: 4,
    });
  });
});
