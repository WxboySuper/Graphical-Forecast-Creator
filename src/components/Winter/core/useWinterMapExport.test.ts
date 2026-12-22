import { act, renderHook } from '@testing-library/react';
import OLMap from 'ol/Map';
import Feature from 'ol/Feature';
import Collection from 'ol/Collection';
import Modify from 'ol/interaction/Modify';
import Polygon from 'ol/geom/Polygon';
import { exportMapAsImage } from '../../../utils/exportUtils';
import { useWinterMapExport } from './useWinterMapExport';
import { WINTER_VERTEX_HANDLE_KEY } from './winterVertexHandles';

jest.mock('../../../config/productExposureSelectors', () => ({
  ...jest.requireActual('../../../config/productExposureSelectors'),
  isExportMapExposed: () => true,
}));

jest.mock('../../../utils/exportUtils', () => ({
  ...jest.requireActual('../../../utils/exportUtils'),
  exportMapAsImage: jest.fn(),
  downloadDataUrl: jest.fn(),
}));

const exportMock = exportMapAsImage as jest.MockedFunction<typeof exportMapAsImage>;

describe('useWinterMapExport', () => {
  beforeAll(() => {
    // OpenLayers observes its target size; jsdom has no ResizeObserver.
    class ResizeObserverStub {
      observe() { /* no layout in jsdom */ }
      unobserve() { /* no layout in jsdom */ }
      disconnect() { /* no layout in jsdom */ }
    }
    globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
  });

  beforeEach(() => {
    exportMock.mockReset();
  });

  it('hides the selected area vertex handles while the map is captured', async () => {
    const map = new OLMap({});
    const area = new Feature(new Polygon([[[-96, 42], [-95, 42], [-95, 43], [-96, 42]]]));
    area.setId('selected-area');
    const modify = new Modify({ features: new Collection([area]) });
    modify.set(WINTER_VERTEX_HANDLE_KEY, true);
    map.addInteraction(modify);
    const notify = jest.fn();

    let activeDuringCapture: boolean | null = null;
    exportMock.mockImplementation(async () => {
      activeDuringCapture = modify.getActive();
      return 'data:image/jpeg;base64,AAAA';
    });

    const { result } = renderHook(() => useWinterMapExport(map, notify));
    act(() => result.current.initiateExport());
    await act(async () => {
      await result.current.confirmExport('');
    });

    expect(exportMock).toHaveBeenCalledTimes(1);
    expect(activeDuringCapture).toBe(false);
    expect(modify.getActive()).toBe(true);
  });
});
