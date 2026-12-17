/** The fixture seam stays ready for both data sets until the real account hook replaces it. */
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { useYearRecapData } from './useYearRecapData';

describe('useYearRecapData', () => {
  test('resolves the selected fixture as ready data', () => {
    const dense = useYearRecapData({ userId: 'user-1', dataSet: 'dense' });
    const sparse = useYearRecapData({ userId: 'user-1', dataSet: 'sparse' });

    expect(dense).toEqual({ status: 'ready', data: YEAR_IN_FORECASTING_FIXTURES.dense, error: null });
    expect(sparse).toEqual({ status: 'ready', data: YEAR_IN_FORECASTING_FIXTURES.sparse, error: null });
  });
});
