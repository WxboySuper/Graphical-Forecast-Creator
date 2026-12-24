/**
 * Data source seam for the Year in Forecasting recap.
 *
 * Production reads the signed-in account's retained history through `useYearInForecastingData`
 * for the recap's own year (2026, also after New Year) and maps its `loading`, `signed-out`, `empty`, and `ready` states to the
 * page gates. Development builds keep the dense/sparse sample fixtures selectable for review.
 */
import { useYearInForecastingData } from './data/useYearInForecastingData';
import { YEAR_IN_FORECASTING_FIXTURES, type DataSetId, type YearInForecastingData } from './fixtures';
import { isFixtureDataEnabled } from './reviewTools';
import { GENERIC_YEAR_DATA } from './genericData';

export interface YearRecapDataRequest {
  userId: string;
  dataSet: DataSetId;
  year?: number;
}

export type YearRecapDataState =
  | { status: 'loading'; data: null; error: null }
  | { status: 'signed-out'; data: null; error: null }
  | { status: 'empty'; data: null; error: null }
  | { status: 'error'; data: null; error: string }
  | { status: 'ready'; data: YearInForecastingData; error: null };

/** Resolves the recap data for the signed-in account and requested calendar year. */
export const useYearRecapData = ({
  dataSet,
  year = GENERIC_YEAR_DATA.year,
}: YearRecapDataRequest): YearRecapDataState => {
  const source = useYearInForecastingData(year);

  if (isFixtureDataEnabled()) {
    return { status: 'ready', data: YEAR_IN_FORECASTING_FIXTURES[dataSet], error: null };
  }

  switch (source.status) {
    case 'loading':
      return { status: 'loading', data: null, error: null };
    case 'ready':
      return { status: 'ready', data: source.data, error: null };
    case 'empty':
      return { status: 'empty', data: null, error: null };
    case 'signed-out':
      return { status: 'signed-out', data: null, error: null };
    default:
      // A new source state must be mapped on purpose; show the error gate instead of a sign-in prompt.
      return { status: 'error', data: null, error: 'Your forecast history could not be read.' };
  }
};
