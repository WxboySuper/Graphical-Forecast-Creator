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

  it('keeps vertex handles added during the capture hidden until it ends', async () => {
    const map = new OLMap({});
    const notify = jest.fn();
    const added = new Modify({ features: new Collection() });
    added.set(WINTER_VERTEX_HANDLE_KEY, true);

    let activeDuringCapture: boolean | null = null;
    exportMock.mockImplementation(async () => {
      map.addInteraction(added);
      activeDuringCapture = added.getActive();
      return 'data:image/jpeg;base64,AAAA';
    });

    const { result } = renderHook(() => useWinterMapExport(map, notify));
    act(() => result.current.initiateExport());
    await act(async () => {
      await result.current.confirmExport('');
    });

    expect(activeDuringCapture).toBe(false);
    expect(added.getActive()).toBe(true);
  });

  it('keeps vertex handles hidden until the last of two overlapping captures ends', async () => {
    const map = new OLMap({});
    const notify = jest.fn();
    const modify = new Modify({ features: new Collection() });
    modify.set(WINTER_VERTEX_HANDLE_KEY, true);
    map.addInteraction(modify);

    const finishers: Array<() => void> = [];
    exportMock.mockImplementation(
      () => new Promise((resolve) => {
        finishers.push(() => resolve('data:image/jpeg;base64,AAAA'));
      }),
    );

    const { result } = renderHook(() => useWinterMapExport(map, jest.fn()));
    act(() => {
      void result.current.confirmExport('first');
      void result.current.confirmExport('second');
    });
    expect(finishers).toHaveLength(2);

    await act(async () => {
      finishers[0]();
      await Promise.resolve();
    });
    expect(modify.getActive()).toBe(false);

    await act(async () => {
      finishers[1]();
      await Promise.resolve();
    });
    expect(modify.getActive()).toBe(true);
  });
});
