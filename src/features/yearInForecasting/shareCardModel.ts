/** The data a share card shows, derived once from the fixture and derivations. */
import type { CardFormat } from './copyTypes';
import type { FocusStop, HazardSlice, ShiftSummary } from './derive';
import { cameBack, isSteadyFocus } from './derive';
import type { YearInForecastingData } from './fixtures';
import { MONTH_NAMES, formatMiles, plural } from './format';
import type { DerivedYear } from './model';

export const CARD_SIZES: Record<CardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
};

export interface ShareCardModel {
  hasForecastHistory?: boolean;
  gradedCount?: number;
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
  if (!cameBack(shift)) return `${moved}.`;
  return `${moved}, then came back within ${formatMiles({ miles: shift.closingMiles })} miles.`;
};

/** Summary line for any year, shifting or not. */
const cardBlurb = ({ data, derived }: { data: YearInForecastingData; derived: DerivedYear }): string => {
  if (!data.forecastCount) return 'Only available records are included. All-time totals are kept separate from the year.';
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

/** Year figures remain separate from all-time totals, even on an account-only card. */
const personalCardStats = (data: YearInForecastingData): ShareCardModel['stats'] => {
  if (data.forecastCount > 0) return [
    { value: data.forecastCount, label: 'Forecasts' },
    { value: data.forecastDays, label: 'Outlook days' },
    { value: data.longestStreakDays, label: 'Longest streak' },
  ];
  if (data.gradedForecasts > 0) return [{ value: data.gradedForecasts, label: 'Grade cards in 2026' }];
  return (data.accountTotals ?? []).slice(0, 3).map((total) => ({ ...total, label: `All-time ${total.label}` }));
};

const personalCardBasis = (data: YearInForecastingData, derived: DerivedYear): string => {
  if (!data.forecastCount) return data.gradedForecasts > 0
    ? 'Your recorded 2026 grade history.' : 'All-time account activity. No 2026 forecast history was available.';
  const dates = data.forecastDates?.length;
  const activity = dates ? `${dates} forecast dates across ${derived.activeMonths} months.` : derived.type.basis;
  const peak = derived.peak;
  const busiest = peak ? ` Busiest: ${peak.leaders.map(({ month }) => MONTH_NAMES[month]).join(', ')} with ${peak.peak.count}.` : '';
  return `${activity}${busiest}${data.gradedForecasts ? ` ${data.gradedForecasts} grade cards.` : ''}`;
};

/** Builds the share card model from the fixture and derivations. */
export const buildShareCardModel = (data: YearInForecastingData, derived: DerivedYear): ShareCardModel => ({
  hasForecastHistory: data.forecastCount > 0,
  gradedCount: data.gradedForecasts,
  year: data.year,
  title: data.forecastCount > 0 ? derived.type.title : 'Your GFC record',
  basis: personalCardBasis(data, derived),
  blurb: cardBlurb({ data, derived }),
  stats: personalCardStats(data),
  shift: derived.shift,
  stops: derived.stops,
  hazards: derived.hazards,
  graded: cardGraded({ data }),
  months: data.months.map((month) => ({ month: month.month, count: month.forecasts })),
  peakMonths: derived.peak?.leaders.map((leader) => leader.month) ?? [],
  activeMonths: derived.activeMonths,
  deficitLine: data.forecastCount === 0 ? 'No 2026 forecast ledger was available. This card uses only the records shown.' : data.gradedForecasts > 0 ? null : cardDeficitLine({ hazards: derived.hazards }),
});
