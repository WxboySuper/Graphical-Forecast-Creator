export type Hazard = 'Hail' | 'Wind' | 'Tornado';

export type FocusCenter = {
  month: string;
  lat: number;
  lon: number;
};

export type YearFixture = {
  kind: 'dense' | 'sparse';
  forecasts: number;
  forecastDays: number;
  longestStreak: number;
  byMonth: number[];
  focus?: FocusCenter[];
  hazardMix?: Record<Hazard, number>;
  gradedForecasts: number;
  bestGradedDay?: { date: string; grade: string; hazard: Hazard };
};

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const focus: FocusCenter[] = [
  [31, -90], [31.5, -92], [32, -91], [34, -95], [35.5, -97.5], [40, -99],
  [45, -100], [44, -93], [41, -90], [36, -95], [33, -89], [32, -88],
].map(([lat, lon], index) => ({ month: MONTHS[index], lat, lon }));

export const DENSE_FIXTURE: YearFixture = {
  kind: 'dense',
  forecasts: 48,
  forecastDays: 96,
  longestStreak: 6,
  byMonth: [1, 2, 4, 8, 9, 7, 3, 2, 3, 4, 3, 2],
  focus,
  hazardMix: { Hail: 42, Wind: 31, Tornado: 27 },
  gradedForecasts: 18,
  bestGradedDay: { date: 'May 19', grade: 'A-', hazard: 'Hail' },
};

export const SPARSE_FIXTURE: YearFixture = {
  kind: 'sparse',
  forecasts: 3,
  forecastDays: 5,
  longestStreak: 1,
  byMonth: [0, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0, 0],
  gradedForecasts: 0,
};

/** Assigns a descriptive activity label without implying forecast skill.
 * @param fixture The activity and hazard statistics for the year.
 * @returns A title and a short explanation based only on observed activity.
 */
export const getForecasterTitle = (fixture: YearFixture): { title: string; reason: string } => {
  if (fixture.forecasts < 12) {
    return { title: 'The early observer', reason: `Based on ${fixture.forecasts} forecasts. This title reflects activity only, not forecasting skill.` };
  }
  const mix = fixture.hazardMix;
  const leading = mix ? (Object.entries(mix).sort((a, b) => b[1] - a[1])[0] as [Hazard, number]) : null;
  if (leading && leading[1] >= 40) {
    return { title: `The ${leading[0].toLowerCase()} watcher`, reason: `${leading[0]} was your most common hazard at ${leading[1]}%. This describes your forecast mix, not accuracy.` };
  }
  return { title: 'The all-hazards observer', reason: 'No single hazard reached 40% of your forecast mix, so your title follows the range you covered.' };
};

