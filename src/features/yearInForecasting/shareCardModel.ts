/** The data a share card shows, derived once from the fixture and derivations. */
import type { CardFormat } from './copyTypes';
import type { FocusStop, HazardSlice, ShiftSummary } from './derive';
import type { YearInForecastingData } from './fixtures';
import { MONTH_NAMES, formatMiles, plural } from './format';
import type { DerivedYear } from './model';

export const CARD_SIZES: Record<CardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
};

export interface ShareCardModel {
  year: number;
  title: string;
  basis: string;
  blurb: string;
  stats: Array<{ value: number; label: string }>;
  shift: ShiftSummary | null;
  stops: FocusStop[];
  hazards: HazardSlice[] | null;
  graded: { date: string; grade: string; hazard: string; count: number } | null;
  months: Array<{ month: number; count: number }>;
  peakMonth: number | null;
  activeMonths: number;
  deficitLine: string | null;
}

const shiftBlurb = ({ shift }: { shift: ShiftSummary }): string =>
  `Focus moved about ${formatMiles({ miles: shift.miles })} miles between the ${MONTH_NAMES[shift.from.month]} and ${MONTH_NAMES[shift.to.month]} centres, then came back within ${formatMiles({ miles: shift.closingMiles })} miles.`;

const cardBlurb = ({ data, derived }: { data: YearInForecastingData; derived: DerivedYear }): string => {
  if (derived.shift) return shiftBlurb({ shift: derived.shift });
  return `${plural({ count: data.forecastCount, singular: 'forecast' })} across ${plural({ count: derived.activeMonths, singular: 'month' })}. A record just getting started.`;
};

const cardGraded = ({ data }: { data: YearInForecastingData }): ShareCardModel['graded'] => {
  const day = data.bestGradedDay;
  if (!day) return null;
  return {
    date: `${MONTH_NAMES[day.month]} ${day.day}`,
    grade: day.grade,
    hazard: day.hazard,
    count: data.gradedForecasts,
  };
};

const cardDeficitLine = ({ hazards }: { hazards: HazardSlice[] | null }): string | null =>
  hazards ? null : 'No hazard mix or graded days are recorded for this year yet. A missing grade is not zero.';

export const buildShareCardModel = (data: YearInForecastingData, derived: DerivedYear): ShareCardModel => ({
  year: data.year,
  title: derived.type.title,
  basis: derived.type.basis,
  blurb: cardBlurb({ data, derived }),
  stats: [
    { value: data.forecastCount, label: 'Forecasts' },
    { value: data.forecastDays, label: 'Forecast days' },
    { value: data.longestStreakDays, label: 'Longest streak' },
  ],
  shift: derived.shift,
  stops: derived.stops,
  hazards: derived.hazards,
  graded: cardGraded({ data }),
  months: data.months.map((month) => ({ month: month.month, count: month.forecasts })),
  peakMonth: derived.peak?.peak.month ?? null,
  activeMonths: derived.activeMonths,
  deficitLine: cardDeficitLine({ hazards: derived.hazards }),
});
