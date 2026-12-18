/** Bundles every derived value the scenes and the share card need. */
import {
  getActiveMonthCount,
  getConvectiveWindow,
  getFocusSpan,
  getFocusStops,
  getHazardSlices,
  getPeakMonth,
  getShiftSummary,
  type ConvectiveWindow,
  type FocusSpan,
  type FocusStop,
  type HazardSlice,
  type PeakMonthSummary,
  type ShiftSummary,
} from './derive';
import type { YearInForecastingData } from './fixtures';
import { getForecasterType, type ForecasterTypeResult } from './forecasterType';

export interface DerivedYear {
  activeMonths: number;
  peak: PeakMonthSummary | null;
  stops: FocusStop[];
  span: FocusSpan | null;
  shift: ShiftSummary | null;
  hazards: HazardSlice[] | null;
  convective: ConvectiveWindow;
  type: ForecasterTypeResult;
}

/** Bundles every derived value the scenes and card need. */
export const deriveYear = (data: YearInForecastingData): DerivedYear => {
  const stops = getFocusStops(data);
  return {
    activeMonths: getActiveMonthCount(data),
    peak: getPeakMonth(data),
    stops,
    span: getFocusSpan(stops),
    shift: getShiftSummary(stops),
    hazards: getHazardSlices(data),
    convective: getConvectiveWindow(data),
    type: getForecasterType(data),
  };
};
