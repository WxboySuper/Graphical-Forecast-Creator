/** The fixture seam stays ready for both data sets until the real account hook replaces it. */
import { renderHook } from '@testing-library/react';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { useYearRecapData } from './useYearRecapData';

describe('useYearRecapData', () => {
  test('resolves the selected fixture as ready data', () => {
    const dense = renderHook(() => useYearRecapData({ userId: 'user-1', dataSet: 'dense' })).result.current;
    const sparse = renderHook(() => useYearRecapData({ userId: 'user-1', dataSet: 'sparse' })).result.current;

    expect(dense).toEqual({ status: 'ready', data: YEAR_IN_FORECASTING_FIXTURES.dense, error: null });
    expect(sparse).toEqual({ status: 'ready', data: YEAR_IN_FORECASTING_FIXTURES.sparse, error: null });
  });
});
