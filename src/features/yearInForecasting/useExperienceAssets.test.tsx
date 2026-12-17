/** Asset hook reports real font failures and stalled loads so export can fall back. */
import { act, renderHook, waitFor } from '@testing-library/react';
import { loadExperienceFonts } from './fonts';
import { loadBaseMapPaths } from './mapProjection';
import { FONT_LOAD_TIMEOUT_MS, MAP_LOAD_TIMEOUT_MS, useExperienceAssets } from './useExperienceAssets';

jest.mock('./fonts', () => ({
  loadExperienceFonts: jest.fn(),
}));

jest.mock('./mapProjection', () => ({
  loadBaseMapPaths: jest.fn(),
}));

const mockedLoadFonts = loadExperienceFonts as jest.Mock;
const mockedLoadMap = loadBaseMapPaths as jest.Mock;

describe('useExperienceAssets', () => {
  beforeEach(() => {
    mockedLoadFonts.mockReset();
    mockedLoadMap.mockReset();
    mockedLoadMap.mockResolvedValue({});
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('marks fonts failed when the font loader rejects', async () => {
    mockedLoadFonts.mockRejectedValue(new Error('offline'));

    const { result } = renderHook(() => useExperienceAssets());

    await waitFor(() => expect(result.current.fontsFailed).toBe(true));
    expect(result.current.fontsReady).toBe(false);
  });

  test('marks fonts failed after the timeout when loading stalls', () => {
    jest.useFakeTimers();
    mockedLoadFonts.mockReturnValue(new Promise(() => {}));

    const { result, unmount } = renderHook(() => useExperienceAssets());
    expect(result.current.fontsFailed).toBe(false);

    act(() => {
      jest.advanceTimersByTime(FONT_LOAD_TIMEOUT_MS);
    });

    expect(result.current.fontsFailed).toBe(true);
    expect(result.current.fontsReady).toBe(false);
    unmount();
  });

  test('marks map failed after the timeout when loading stalls', () => {
    jest.useFakeTimers();
    mockedLoadFonts.mockResolvedValue(undefined);
    mockedLoadMap.mockReturnValue(new Promise(() => {}));

    const { result, unmount } = renderHook(() => useExperienceAssets());
    expect(result.current.mapFailed).toBe(false);

    act(() => {
      jest.advanceTimersByTime(MAP_LOAD_TIMEOUT_MS);
    });

    expect(result.current.mapFailed).toBe(true);
    expect(result.current.mapPaths).toBeNull();
    unmount();
  });
});
