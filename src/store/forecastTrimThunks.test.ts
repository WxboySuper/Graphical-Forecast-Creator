/**
 * On-demand outlook trim tests. Verify border and coastal trim also trims
 * custom outlook layer features, and that undo restores them.
 */
import type { Polygon } from 'geojson';
import { CUSTOM_PRODUCTS_SCHEMA_VERSION, type CustomPolygonFeature, type OneOffCustomLayer } from '../types/customProducts';
import { asCustomLayerId } from '../lib/customProducts';
import reducer, { addCustomFeature, addCustomLayer, undoLastEdit, type ForecastState } from './forecastSlice';
import { trimCurrentDayOutlooksToLand } from './forecastTrimThunks';
import type { RootState } from './index';
import { buildLandMask } from '../utils/outlookPolygonMasking/buildLandMask';
import { loadVendoredBoundaryGeoBundle } from '../utils/outlookPolygonMasking/loadVendoredBoundaryGeoBundle';
import type { LandMaskStrategy } from '../utils/outlookPolygonMasking/types';
import { getCachedLandMask } from '../utils/outlookPolygonMasking/landMaskRuntime';

jest.mock('../utils/outlookPolygonMasking/landMaskRuntime', () => ({
  getCachedLandMask: jest.fn(),
}));

const STRATEGY: LandMaskStrategy = 'us-country-minus-great-lakes';

const layer = (): OneOffCustomLayer => ({
  schemaVersion: CUSTOM_PRODUCTS_SCHEMA_VERSION,
  id: asCustomLayerId('layer-1'),
  label: 'Winter impacts',
  order: 0,
  categories: [
    { id: 'cat-1' as never, label: 'Minor', order: 0, style: { fillColor: '#22c55e', fillOpacity: .5, strokeColor: '#111827', strokeOpacity: 1, strokeWidth: 2, hatch: 'none' } },
  ],
  features: [],
  createdAt: '2026-07-17T12:00:00.000Z',
  updatedAt: '2026-07-17T12:00:00.000Z',
});

/** A one-degree square whose south-west corner is at (west, south). */
const square = (west: number, south: number): Polygon => ({
  type: 'Polygon',
  coordinates: [[[west, south], [west + 1, south], [west + 1, south + 1], [west, south + 1], [west, south]]],
});

const customFeature = (id: string, geometry: Polygon): CustomPolygonFeature => ({
  type: 'Feature',
  id,
  geometry,
  properties: { customLayerId: asCustomLayerId('layer-1'), categoryId: 'cat-1' as never, title: 'Minor' },
});

const buildState = (features: CustomPolygonFeature[]): ForecastState => {
  let state = reducer(undefined, addCustomLayer(layer()));
  features.forEach((feature) => {
    state = reducer(state, addCustomFeature(feature));
  });
  return state;
};

/** Runs the real trim thunk against a live forecast reducer, applying each dispatched plain action. */
const runTrim = async (initial: ForecastState): Promise<ForecastState> => {
  let current = initial;
  const getState = () => ({ forecast: current }) as unknown as RootState;
  const dispatch = (action: unknown): unknown => {
    if (typeof action === 'function') {
      return (action as (d: typeof dispatch, g: typeof getState) => unknown)(dispatch, getState);
    }
    current = reducer(current, action as Parameters<typeof reducer>[1]);
    return action;
  };
  await (trimCurrentDayOutlooksToLand({ strategy: STRATEGY }) as unknown as (
    d: typeof dispatch,
    g: typeof getState,
  ) => Promise<void>)(dispatch, getState);
  return current;
};

describe('trimCurrentDayOutlooksToLand with custom layers', () => {
  const landMask = buildLandMask(STRATEGY, loadVendoredBoundaryGeoBundle());

  beforeEach(() => {
    if (!landMask) {
      throw new Error('Expected land mask');
    }
    jest.mocked(getCachedLandMask).mockReturnValue(landMask);
  });

  test('removes custom features that fall entirely outside the land mask', async () => {
    const oceanOnly = customFeature('ocean', square(-150, 20));
    const onLand = customFeature('land', square(-98, 38));
    const state = buildState([oceanOnly, onLand]);

    const trimmed = await runTrim(state);

    const features = trimmed.forecastCycle.days[1]!.customLayers!.layers[0]!.features;
    expect(features.map((feature) => feature.id)).toEqual(['land']);
    expect(trimmed.lastTrimResult?.removedCount).toBe(1);
  });

  test('undo restores custom features removed by trim', async () => {
    const state = buildState([customFeature('ocean', square(-150, 20))]);

    const trimmed = await runTrim(state);
    expect(trimmed.forecastCycle.days[1]!.customLayers!.layers[0]!.features).toHaveLength(0);

    const undone = reducer(trimmed, undoLastEdit());
    expect(undone.forecastCycle.days[1]!.customLayers!.layers[0]!.features.map((feature) => feature.id)).toEqual(['ocean']);
  });
});
