/** Drawing and framing of one shared day, with the OpenLayers canvas and tiles stubbed. */
import { render } from '@testing-library/react';
import SharedForecastMap from './SharedForecastMap';
import type { SharedForecastDay } from './shareApi';

const mockView = { fit: jest.fn(), setCenter: jest.fn(), setZoom: jest.fn() };
const mockLayers: Array<{ source: { getFeatures: () => Array<{ getStyle: () => { getFill: () => { getColor: () => string } } }> } }> = [];

jest.mock('ol/Map', () => ({
  __esModule: true,
  default: jest.fn(() => ({ getView: () => mockView, updateSize: jest.fn(), setTarget: jest.fn() })),
}));
jest.mock('ol/View', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('ol/layer/Tile', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('ol/layer/Vector', () => ({
  __esModule: true,
  default: jest.fn((options) => { mockLayers.push(options); }),
}));
jest.mock('../../components/Map/openLayersMapStyles', () => ({
  ...jest.requireActual('../../components/Map/openLayersMapStyles'),
  createTileSource: jest.fn(),
}));
jest.mock('../../components/Map/openLayersBasemap', () => ({
  beginOpenFreeMapBasemapRequest: jest.fn(() => 1),
  loadOpenFreeMapBasemap: jest.fn(),
}));
jest.mock('../../components/Map/accessibleMapConfig', () => ({ createAccessibleMapConfig: (options: unknown) => options }));
jest.mock('../../components/Map/Legend', () => ({ __esModule: true, default: () => null }));

const square = {
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'Polygon' as const, coordinates: [[[-98, 34], [-96, 34], [-96, 36], [-98, 36], [-98, 34]]] },
};
const day = (overrides: Partial<SharedForecastDay> = {}): SharedForecastDay => ({
  day: 1, validDate: '', issueDate: '', issuanceTime: '', outlooks: { tornado: [['5%', [square]]] }, ...overrides,
});
const drawn = () => mockLayers[0].source.getFeatures();
const fillAlpha = () => Number(drawn()[0].getStyle().getFill().getColor().split(',')[3].replace(')', ''));

describe('SharedForecastMap', () => {
  beforeEach(() => { jest.clearAllMocks(); mockLayers.length = 0; });

  test('draws and frames all Mesoscale polygons', () => {
    const area = { title: 'West', hazard: 'Wind', geometry: square.geometry,
      validStart: '2026-10-15T12:00:00Z', validEnd: '2026-10-15T18:00:00Z' };
    render(<SharedForecastMap areas={[area, { ...area, title: 'East' }]} />);
    expect(drawn()).toHaveLength(2);
    expect(mockView.fit).toHaveBeenCalledTimes(1);
  });

  test('keeps the map safe when neither optional shape prop is present', () => {
    const missingProps = {} as Parameters<typeof SharedForecastMap>[0];
    expect(() => render(<SharedForecastMap {...missingProps} />)).not.toThrow();
  });

  test('draws the chosen outlook and frames it', () => {
    render(<SharedForecastMap day={day()} outlookType="tornado" />);

    expect(drawn()).toHaveLength(1);
    expect(mockView.fit).toHaveBeenCalledTimes(1);
  });

  test('uses the OpenFreeMap vector basemap below forecast polygons', async () => {
    const { loadOpenFreeMapBasemap } = await import('../../components/Map/openLayersBasemap');
    render(<SharedForecastMap day={day()} outlookType="tornado" />);

    expect(loadOpenFreeMapBasemap).toHaveBeenCalledWith(expect.objectContaining({ style: 'osm' }));
    expect(jest.mocked(require('../../components/Map/openLayersMapStyles').createTileSource)).not.toHaveBeenCalled();
  });

  test("applies the forecaster's outlook opacity to the fill", () => {
    const first = render(<SharedForecastMap day={day()} outlookType="tornado" />);
    const unchanged = fillAlpha();
    first.unmount();
    mockLayers.length = 0;

    render(<SharedForecastMap day={day({ outlookOpacities: { tornado: 0.5 } })} outlookType="tornado" />);
    expect(fillAlpha()).toBeCloseTo(unchanged / 2);
  });

  test('centres on the continental US when the day has no areas', () => {
    render(<SharedForecastMap day={day({ outlooks: {} })} />);

    expect(drawn()).toHaveLength(0);
    expect(mockView.fit).not.toHaveBeenCalled();
    expect(mockView.setZoom).toHaveBeenCalledWith(4);
  });

  test('skips a shape OpenLayers cannot read and keeps the rest', () => {
    const broken = { ...square, geometry: { type: 'Nonsense' } } as unknown as typeof square;
    render(<SharedForecastMap day={day({ outlooks: { tornado: [['5%', [broken, square]]] } })} outlookType="tornado" />);

    expect(drawn()).toHaveLength(1);
  });
});
