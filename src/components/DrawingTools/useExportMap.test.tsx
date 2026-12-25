/**
 * Export-map hook tests. Verify map capture, formatted filenames, download helpers,
 * and error handling around the drawing-tools export flow.
 */
import { renderHook, act } from '@testing-library/react';
import type { RefObject } from 'react';
import { useExportMap } from './useExportMap';
import { exportMapAsImage, downloadDataUrl, getFormattedDate } from '../../utils/exportUtils';
import type { ForecastMapHandle } from '../Map/ForecastMap';
import { trackEvent } from '../../lib/telemetry/events';

jest.mock('../../utils/exportUtils', () => ({
  exportMapAsImage: jest.fn(),
  downloadDataUrl: jest.fn(),
  getFormattedDate: jest.fn(() => '2026-04-22 15:49'),
}));
jest.mock('../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));

const mockExportMapAsImage = exportMapAsImage as jest.MockedFunction<typeof exportMapAsImage>;
const mockDownloadDataUrl = downloadDataUrl as jest.MockedFunction<typeof downloadDataUrl>;
const mockGetFormattedDate = getFormattedDate as jest.MockedFunction<typeof getFormattedDate>;
type MockMapHandle = {
  getEngine: () => 'openlayers';
  getMap: () => unknown;
  getView: () => { center: [number, number]; zoom: number };
};

type RenderProps = {
  disabled: boolean;
  current: MockMapHandle | null;
};

const createMapRef = (current: MockMapHandle | null) => ({ current } as RefObject<ForecastMapHandle | null>);

describe('useExportMap', () => {
  const addToast = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetFormattedDate.mockReturnValue('2026-04-22 15:49');
  });

  test('rejects disabled and invalid export preconditions', () => {
    const { result, rerender } = renderHook(
      ({ disabled, current }: RenderProps) =>
        useExportMap({
          mapRef: createMapRef(current),
          isExportDisabled: disabled,
          addToast,
        }),
      { initialProps: { disabled: true, current: null } }
    );

    act(() => result.current.initiateExport());
    expect(addToast).toHaveBeenCalledWith(expect.stringContaining('currently unavailable'), 'warning');
    expect(result.current.isModalOpen).toBe(false);

    rerender({ disabled: false, current: null });
    act(() => result.current.initiateExport());
    expect(addToast).toHaveBeenCalledWith('Map reference not available. Cannot export.', 'error');

    rerender({
      disabled: false,
      current: {
        getEngine: () => 'openlayers',
        getMap: () => null,
        getView: () => ({ center: [0, 0], zoom: 1 }),
      },
    });
    act(() => result.current.initiateExport());
    expect(addToast).toHaveBeenCalledWith('Map not fully loaded. Please try again.', 'error');

  });

  test('exports successfully and closes the modal', async () => {
    const map = { id: 'map-1' };
    const current: MockMapHandle = {
      getEngine: () => 'openlayers',
      getMap: () => map,
      getView: () => ({ center: [0, 0], zoom: 1 }),
    };

    mockExportMapAsImage.mockResolvedValue('data:image/jpeg;base64,abc');

    const { result } = renderHook(() =>
      useExportMap({
        mapRef: createMapRef(current),
        isExportDisabled: false,
        addToast,
      })
    );

    act(() => result.current.initiateExport());
    expect(result.current.isModalOpen).toBe(true);

    await act(async () => {
      await result.current.confirmExport('Storm Day');
    });

    expect(mockExportMapAsImage).toHaveBeenCalledWith(
      map,
      expect.objectContaining({
        title: 'Storm Day',
        format: 'jpeg',
        quality: 0.92,
        includeLegendAndStatus: true,
      })
    );
    expect(mockDownloadDataUrl).toHaveBeenCalledWith('data:image/jpeg;base64,abc', 'forecast-outlook-2026-04-22 15:49.jpg');
    expect(addToast).toHaveBeenCalledWith('Export download started. Choose a save location to finish.', 'info');
    expect(trackEvent).toHaveBeenCalledWith('forecast_exported', 'jpeg');
    expect(result.current.isExporting).toBe(false);
    expect(result.current.isModalOpen).toBe(false);

    act(() => result.current.initiateExport());
    act(() => result.current.cancelExport());
    expect(result.current.isModalOpen).toBe(false);
  });

  test('lets a workspace set the filename prefix, legend selector, and its own export event', async () => {
    const map = { id: 'map-2' };
    const current: MockMapHandle = {
      getEngine: () => 'openlayers',
      getMap: () => map,
      getView: () => ({ center: [0, 0], zoom: 1 }),
    };
    const onExported = jest.fn();
    mockExportMapAsImage.mockResolvedValue('data:image/jpeg;base64,winter');

    const { result } = renderHook(() =>
      useExportMap({
        mapRef: createMapRef(current),
        isExportDisabled: false,
        addToast,
        filenamePrefix: 'winter-forecast-map',
        legendSelector: '.winter-legend__panel',
        exportRootSelector: '.winter-map-export-root',
        hiddenSelectors: ['.winter-legend__toggle'],
        onExported,
      })
    );

    await act(async () => {
      await result.current.confirmExport('Winter storm');
    });

    expect(mockExportMapAsImage).toHaveBeenCalledWith(
      map,
      expect.objectContaining({
        title: 'Winter storm',
        legendSelector: '.winter-legend__panel',
        exportRootSelector: '.winter-map-export-root',
        hiddenSelectors: ['.winter-legend__toggle'],
      })
    );
    expect(mockDownloadDataUrl).toHaveBeenCalledWith(
      'data:image/jpeg;base64,winter',
      'winter-forecast-map-2026-04-22 15:49.jpg'
    );
    expect(onExported).toHaveBeenCalledTimes(1);
  });

  test('surfaces export failures', async () => {
    const current: MockMapHandle = {
      getEngine: () => 'openlayers',
      getMap: () => ({ id: 'map-1' }),
      getView: () => ({ center: [0, 0], zoom: 1 }),
    };

    mockExportMapAsImage.mockRejectedValue(new Error('boom'));
    const onExported = jest.fn();

    const { result } = renderHook(() =>
      useExportMap({
        mapRef: createMapRef(current),
        isExportDisabled: false,
        addToast,
        onExported,
      })
    );

    await act(async () => {
      await result.current.confirmExport('Broken export');
    });

    expect(addToast).toHaveBeenCalledWith('Failed to export the map. Please try again.', 'error');
    expect(trackEvent).not.toHaveBeenCalled();
    expect(onExported).not.toHaveBeenCalled();
  });
});

