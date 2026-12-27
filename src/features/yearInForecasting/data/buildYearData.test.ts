import type { GradeCard } from '../../../types/forecastGrade';
import type { ForecastLedgerEntry, LedgerDay } from '../../../utils/forecastLedger';
import { buildYearData, CONVECTIVE_SEASON_MONTHS } from './buildYearData';

const entry = (date: string, hazards: LedgerDay['hazards'] = {}): ForecastLedgerEntry => ({
  date,
  workspaceId: 'severe',
  savedAt: `${date}T18:00:00.000Z`,
  days: { 1: { outlooks: Object.keys(hazards).length, hazards } },
});

const card = (overrides: Partial<GradeCard> = {}): GradeCard => ({
  id: 'grade-1',
  createdAt: '2026-05-19T20:00:00.000Z',
  reportDate: '2026-05-19',
  formulaVersion: 'v1',
  grade: 82,
  letter: 'B',
  dataQuality: 'Good',
  productGrades: { hail: 82, wind: 72, tornado: 68 },
  sourceLabel: 'SPC',
  hasSnapshot: false,
  ...overrides,
});

describe('buildYearData', () => {
  test('builds monthly counts, hazard mix, focus centres and grade summary from dense history', () => {
    const result = buildYearData([
      entry('2026-04-30', { hail: [ -97, 35 ], wind: [ -95, 37 ] }),
      entry('2026-05-01', { tornado: [ -99, 39 ] }),
      entry('2026-05-02', { hail: [ -93, 33 ] }),
    ], [card()], 2026);

    expect(result.forecastCount).toBe(3);
    expect(result.forecastDays).toBe(3);
    expect(result.longestStreakDays).toBe(3);
    expect(result.hazardMix).toEqual({ hail: 50, wind: 25, tornado: 25 });
    expect(result.months[3]).toEqual({ month: 3, forecasts: 1, focusCentre: { lat: 36, lon: -96 } });
    expect(result.months[4].forecasts).toBe(2);
    expect(result.gradedForecasts).toBe(1);
    expect(result.bestGradedDay).toEqual({ month: 4, day: 19, grade: 'B', hazard: 'hail' });
    expect(CONVECTIVE_SEASON_MONTHS).toEqual([3, 4, 5, 6]);
  });

  test('preserves nulls for sparse history and empty months', () => {
    const result = buildYearData([entry('2026-03-02', {})], [], 2026);
    expect(result.hazardMix).toBeNull();
    expect(result.bestGradedDay).toBeNull();
    expect(result.months[2]).toEqual({ month: 2, forecasts: 1, focusCentre: null });
    expect(result.months[0].focusCentre).toBeNull();
    expect(result.gradedForecasts).toBe(0);
  });

  test('counts hazards with a recorded null centre but excludes them from monthly focus', () => {
    const result = buildYearData([
      entry('2026-04-01', { hail: null, wind: [-95, 37] }),
    ], [], 2026);
    expect(result.hazardMix).toEqual({ hail: 50, wind: 50, tornado: 0 });
    expect(result.months[3].focusCentre).toEqual({ lat: 37, lon: -95 });
  });

  test('returns a fully empty year and does not cross the calendar-year boundary', () => {
    const empty = buildYearData([], [], 2026);
    expect(empty.forecastCount).toBe(0);
    expect(empty.forecastDays).toBe(0);
    expect(empty.longestStreakDays).toBe(0);
    expect(empty.hazardMix).toBeNull();
    expect(empty.months).toHaveLength(12);
    expect(buildYearData([entry('2025-12-31'), entry('2027-01-01')], [], 2026).forecastCount).toBe(0);
  });

  test('counts forecast dates beyond the saved-cycle display limit and joins streaks across month ends', () => {
    const dates = Array.from({ length: 55 }, (_, index) => {
      const date = new Date(2026, 0, 1 + index);
      const local = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      return entry(local);
    });
    const report = buildYearData(dates, [], 2026);
    expect(report.forecastCount).toBe(55);
    expect(report.longestStreakDays).toBe(55);
    expect(report.months[0].forecasts).toBe(31);
    expect(report.months[1].forecasts).toBe(24);
  });

  test('uses the earliest date when the best grade score is tied', () => {
    const report = buildYearData([], [
      card({ id: 'later', reportDate: '2026-09-12', grade: 91, letter: 'A' }),
      card({ id: 'earlier', reportDate: '2026-02-03', grade: 91, letter: 'A', productGrades: { wind: 91 } }),
    ], 2026);
    expect(report.bestGradedDay).toEqual({ month: 1, day: 3, grade: 'A', hazard: 'wind' });
  });
});

describe('hazard shares for equal counts', () => {
  const mixOf = (hail: number, wind: number, tornado: number) => {
    const total = Math.max(hail, wind, tornado);
    return buildYearData(Array.from({ length: total }, (_, index) => entry(
      `2026-03-${String(index + 1).padStart(2, '0')}`,
      {
        ...(index < hail ? { hail: null } : {}),
        ...(index < wind ? { wind: null } : {}),
        ...(index < tornado ? { tornado: null } : {}),
      },
    )), [], 2026).hazardMix;
  };

  test('never shows equal counts as different percentages', () => {
    expect(mixOf(1, 1, 1)).toEqual({ hail: 33, wind: 33, tornado: 33 });
    expect(mixOf(1, 1, 4)).toEqual({ hail: 17, wind: 17, tornado: 66 });
    expect(mixOf(3, 3, 1)).toEqual({ hail: 43, wind: 43, tornado: 14 });
  });
});


test('preserves distinct dates, every recorded hazard centre and finite grade observations', () => {
  const result = buildYearData([
    entry('2026-05-10', { hail: [-97, 35], wind: [-96, 36], tornado: null }),
    { ...entry('2026-05-10', { custom: [-95, 37] }), workspaceId: 'custom' },
    entry('2026-05-11'),
  ], [card(), card({ id: 'repeat', grade: 91, letter: 'A' })], 2026);
  expect(result.forecastDates).toEqual([{ date: '2026-05-10', count: 2 }, { date: '2026-05-11', count: 1 }]);
  expect(result.hazardCentres).toHaveLength(3);
  expect(result.hazardCentres?.map(({ hazard }) => hazard)).toEqual(['hail', 'wind', 'custom']);
  expect(result.grades?.map(({ score }) => score)).toEqual([82, 91]);
  expect(result.longestStreakDays).toBe(2);
});

test('lists each covered outlook day once', () => {
  const entry = (date: string, days: number[]) => ({
    date, workspaceId: 'severe' as const, savedAt: `${date}T12:00:00.000Z`,
    days: Object.fromEntries(days.map((day) => [day, { outlooks: 1, hazards: {} }])),
  });
  expect(buildYearData([entry('2026-02-27', [3, 1]), entry('2026-04-05', [1])], [], 2026).coveredOutlookDays).toEqual([1, 3]);
});
