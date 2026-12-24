/** The data a share card shows, derived once from the fixture and derivations. */
import type { CardFormat } from './copyTypes';
import type { FocusStop, HazardSlice, ShiftSummary } from './derive';
import { isSteadyFocus } from './derive';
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
  peakMonths: number[];
  activeMonths: number;
  deficitLine: string | null;
}

/** Summary line for a year with a focus shift. */
const shiftBlurb = ({ shift }: { shift: ShiftSummary }): string => {
  const moved = `Focus moved about ${formatMiles({ miles: shift.miles })} miles between the ${MONTH_NAMES[shift.from.month]} and ${MONTH_NAMES[shift.to.month]} centres`;
  // When the farthest centre is also the last one, nothing came back.
  if (shift.closingTo.month === shift.to.month) return `${moved}.`;
  return `${moved}, then came back within ${formatMiles({ miles: shift.closingMiles })} miles.`;
};

/** Summary line for any year, shifting or not. */
const cardBlurb = ({ data, derived }: { data: YearInForecastingData; derived: DerivedYear }): string => {
  if (isSteadyFocus(derived.shift)) return 'Focus stayed in the same area all year.';
  if (derived.shift) return shiftBlurb({ shift: derived.shift });
  return `${plural({ count: data.forecastCount, singular: 'forecast' })} across ${plural({ count: derived.activeMonths, singular: 'month' })}. A record just getting started.`;
};

/** Best graded day summary for the card, if one exists. */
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

/** Note shown when hazard mix and graded days are missing. */
const cardDeficitLine = ({ hazards }: { hazards: HazardSlice[] | null }): string | null =>
  hazards ? null : 'No hazard mix or graded days are recorded for this year yet. A missing grade is not zero.';

/** Builds the share card model from the fixture and derivations. */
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
  peakMonths: derived.peak?.leaders.map((leader) => leader.month) ?? [],
  activeMonths: derived.activeMonths,
  deficitLine: cardDeficitLine({ hazards: derived.hazards }),
});
