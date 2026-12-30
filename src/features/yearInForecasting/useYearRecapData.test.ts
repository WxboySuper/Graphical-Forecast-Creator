/** The recap data seam maps real history states in production and keeps fixtures dev-only. */
import { renderHook } from '@testing-library/react';
import { buildYearData } from './data/buildYearData';
import { useYearInForecastingData } from './data/useYearInForecastingData';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { getScenes } from './scenes';
import { useYearRecapData } from './useYearRecapData';

jest.mock('./data/useYearInForecastingData', () => ({ useYearInForecastingData: jest.fn() }));

const mockedData = useYearInForecastingData as jest.Mock;

const sparseReport = () => buildYearData([{
  date: '2026-03-02',
  workspaceId: 'severe',
  savedAt: '2026-03-02T18:00:00.000Z',
  days: { 1: { outlooks: 0, hazards: {} } },
}], [], 2026);

describe('useYearRecapData', () => {
  beforeEach(() => {
    globalThis.__GFC_DEV_MODE__ = false;
    mockedData.mockReset();
  });

  afterEach(() => {
    globalThis.__GFC_DEV_MODE__ = false;
  });

  test('maps the loading source state to the loading gate', () => {
    mockedData.mockReturnValue({ status: 'loading', data: null });

    const { result } = renderHook(() =>
      useYearRecapData({ userId: 'user-1', dataSet: 'sparse' }),
    );

    expect(result.current).toEqual({ status: 'loading', data: null, error: null });
  });

  test('keeps reading the 2026 recap year after New Year', () => {
    jest.useFakeTimers({ now: new Date('2027-01-05T12:00:00') });
    const data = YEAR_IN_FORECASTING_FIXTURES.dense;
    mockedData.mockReturnValue({ status: 'ready', data });

    const { result } = renderHook(() =>
      useYearRecapData({ userId: 'user-1', dataSet: 'sparse' }),
    );

    expect(mockedData).toHaveBeenCalledWith(2026);
    expect(result.current).toEqual({ status: 'ready', data, error: null });
    jest.useRealTimers();
  });

  test('passes an explicit year through to the account hook', () => {
    const data = YEAR_IN_FORECASTING_FIXTURES.dense;
    mockedData.mockReturnValue({ status: 'ready', data });

    renderHook(() =>
      useYearRecapData({ userId: 'user-1', dataSet: 'dense', year: 2025 }),
    );

    expect(mockedData).toHaveBeenCalledWith(2025);
  });

  test('maps empty and signed-out history to the page gates', () => {
    mockedData.mockReturnValue({ status: 'empty', data: sparseReport() });
    const empty = renderHook(() =>
      useYearRecapData({ userId: 'user-1', dataSet: 'dense', year: 2026 }),
    ).result.current;

    mockedData.mockReturnValue({ status: 'signed-out', data: null });
    const signedOut = renderHook(() =>
      useYearRecapData({ userId: 'user-1', dataSet: 'dense', year: 2026 }),
    ).result.current;

    expect(empty).toEqual({ status: 'empty', data: null, error: null });
    expect(signedOut).toEqual({ status: 'signed-out', data: null, error: null });
  });

  test('keeps sparse real history ready and drops scenes without their input', () => {
    const report = sparseReport();
    mockedData.mockReturnValue({ status: 'ready', data: report });

    const { result } = renderHook(() =>
      useYearRecapData({ userId: 'user-1', dataSet: 'dense', year: 2026 }),
    );

    expect(result.current).toEqual({ status: 'ready', data: report, error: null });
    const data = result.current.data;
    expect(data).not.toBeNull();
    expect(getScenes(data!)).toEqual(['cover', 'tease', 'volume', 'calendar', 'rhythm', 'days', 'title', 'card']);
  });

  test('keeps dense and sparse fixtures selectable in development builds only', () => {
    globalThis.__GFC_DEV_MODE__ = true;
    mockedData.mockReturnValue({ status: 'empty', data: sparseReport() });

    const dense = renderHook(() =>
      useYearRecapData({ userId: 'user-1', dataSet: 'dense' }),
    ).result.current;
    const sparse = renderHook(() =>
      useYearRecapData({ userId: 'user-1', dataSet: 'sparse' }),
    ).result.current;

    expect(dense).toEqual({ status: 'ready', data: YEAR_IN_FORECASTING_FIXTURES.dense, error: null });
    expect(sparse).toEqual({ status: 'ready', data: YEAR_IN_FORECASTING_FIXTURES.sparse, error: null });
  });
});
