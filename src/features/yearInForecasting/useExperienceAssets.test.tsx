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

  test.each([
    {
      asset: 'fonts',
      timeoutMs: FONT_LOAD_TIMEOUT_MS,
      failedKey: 'fontsFailed',
      valueKey: 'fontsReady',
      expectedValue: false,
    },
    {
      asset: 'map',
      timeoutMs: MAP_LOAD_TIMEOUT_MS,
      failedKey: 'mapFailed',
      valueKey: 'mapPaths',
      expectedValue: null,
    },
  ])('marks $asset failed after the timeout when loading stalls', ({ asset, timeoutMs, failedKey, valueKey, expectedValue }) => {
    jest.useFakeTimers();
    if (asset === 'fonts') {
      mockedLoadFonts.mockReturnValue(new Promise(() => {}));
      mockedLoadMap.mockResolvedValue({});
    } else {
      mockedLoadFonts.mockResolvedValue(undefined);
      mockedLoadMap.mockReturnValue(new Promise(() => {}));
    }

    const { result, unmount } = renderHook(() => useExperienceAssets());

    act(() => {
      jest.advanceTimersByTime(timeoutMs);
    });

    expect(result.current[failedKey as 'fontsFailed' | 'mapFailed']).toBe(true);
    expect(result.current[valueKey as 'fontsReady' | 'mapPaths']).toEqual(expectedValue);
    unmount();
  });
});
