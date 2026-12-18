/**
 * Data source seam for the Year in Forecasting recap.
 *
 * Fixtures are the only source for now. Slice 1 adds the real account history hook under
 * `./data/`; swapping sources only replaces this hook body while the page keeps handling the
 * `loading`, `empty`, `error`, and `ready` states below.
 */
import { YEAR_IN_FORECASTING_FIXTURES, type DataSetId, type YearInForecastingData } from './fixtures';

export interface YearRecapDataRequest {
  userId: string;
  dataSet: DataSetId;
}

export type YearRecapDataState =
  | { status: 'loading'; data: null; error: null }
  | { status: 'empty'; data: null; error: null }
  | { status: 'error'; data: null; error: string }
  | { status: 'ready'; data: YearInForecastingData; error: null };

/** Resolves the recap data for the signed-in account. */
export const useYearRecapData = ({ dataSet }: YearRecapDataRequest): YearRecapDataState => ({
  status: 'ready',
  data: YEAR_IN_FORECASTING_FIXTURES[dataSet],
  error: null,
});
