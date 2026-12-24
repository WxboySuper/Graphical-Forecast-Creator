/** Fixture integrity and pure derivations for Year in Forecasting. */
import {
  CONVECTIVE_WINDOW_MONTHS,
  distanceMiles,
  getActiveMonthCount,
  getConvectiveWindow,
  getFocusSpan,
  getFocusStops,
  getHazardSlices,
  getPeakMonth,
  getShiftSummary,
} from './derive';
import { resolveDataSetId, YEAR_IN_FORECASTING_FIXTURES, type YearInForecastingData } from './fixtures';
import {
  MONTH_NAMES,
  MONTH_SHORT,
  formatDegrees,
  formatLat,
  formatLon,
  formatMiles,
  joinWithAnd,
  plural,
} from './format';
import { deriveYear } from './model';

const dense = YEAR_IN_FORECASTING_FIXTURES.dense;
const sparse = YEAR_IN_FORECASTING_FIXTURES.sparse;

const countsOf = ({ data }: { data: YearInForecastingData }): number[] =>
  data.months.map((month) => month.forecasts);

const windowSummary = ({ data }: { data: YearInForecastingData }) => {
  const window = getConvectiveWindow(data);
  return {
    window,
    months: window.months.map((entry) => [MONTH_SHORT[entry.month], entry.count]),
    peak: window.peak ? [MONTH_SHORT[window.peak.month], window.peak.count] : null,
  };
};

describe('Year in Forecasting fixtures', () => {
  test('dense sample totals match the brief', () => {
    expect(dense).toMatchObject({
      year: 2026,
      forecastCount: 48,
      forecastDays: 96,
      longestStreakDays: 6,
      gradedForecasts: 18,
    });
    expect(dense.hazardMix).toEqual({ hail: 42, wind: 31, tornado: 27 });
    expect(dense.bestGradedDay).toEqual({ month: 4, day: 19, grade: 'A-', hazard: 'hail' });
  });

  test('dense monthly counts sum to the year total and carry all twelve focus centres', () => {
    expect(countsOf({ data: dense })).toEqual([1, 2, 4, 8, 9, 7, 3, 2, 3, 4, 3, 2]);
    expect(countsOf({ data: dense }).reduce((sum, count) => sum + count, 0)).toBe(48);
    expect(dense.months.every((month) => month.focusCentre !== null)).toBe(true);
    expect(dense.months[0].focusCentre).toEqual({ lat: 31, lon: -90 });
    expect(dense.months[6].focusCentre).toEqual({ lat: 45, lon: -100 });
    expect(dense.months[11].focusCentre).toEqual({ lat: 32, lon: -88 });
  });

  test('sparse sample matches the brief and leaves unrecorded fields empty, never zero-filled', () => {
    expect(sparse).toMatchObject({ forecastCount: 3, forecastDays: 5, longestStreakDays: 1, gradedForecasts: 0 });
    expect(sparse.hazardMix).toBeNull();
    expect(sparse.bestGradedDay).toBeNull();
    expect(countsOf({ data: sparse })).toEqual([0, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0, 0]);
    expect(sparse.months.every((month) => month.focusCentre === null)).toBe(true);
  });

  test('data set query values resolve safely', () => {
    expect(resolveDataSetId('sparse')).toBe('sparse');
    expect(resolveDataSetId('dense')).toBe('dense');
    expect(resolveDataSetId(null)).toBe('dense');
    expect(resolveDataSetId('anything-else')).toBe('dense');
  });
});

describe('focus trail derivations', () => {
  test('dense stops follow calendar order', () => {
    const stops = getFocusStops(dense);
    expect(stops).toHaveLength(12);
    expect(stops.map((stop) => stop.month)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  test('dense span covers 14 degrees of latitude and 12 of longitude', () => {
    const span = getFocusSpan(getFocusStops(dense));
    expect(span).not.toBeNull();
    expect(span?.latSpan).toBe(14);
    expect(span?.lonSpan).toBe(12);
    expect(span?.north.month).toBe(6);
    expect(span?.south.month).toBe(0);
    expect(span?.west.month).toBe(6);
    expect(span?.east.month).toBe(11);
  });

  test('sparse data has no stops and no span', () => {
    expect(getFocusStops(sparse)).toEqual([]);
    expect(getFocusSpan([])).toBeNull();
    expect(getFocusSpan(getFocusStops(dense).slice(0, 1))).toBeNull();
  });

  test('the biggest shift runs from January to July and closes back near the start by December', () => {
    const shift = getShiftSummary(getFocusStops(dense));
    expect(shift).not.toBeNull();
    expect(shift).toMatchObject({ dLat: 14, dLon: -10, closingTo: expect.objectContaining({ month: 11 }) });
    expect(shift?.from.month).toBe(0);
    expect(shift?.to.month).toBe(6);
  });

  test('shift distances stay in the expected range and format for display', () => {
    const shift = getShiftSummary(getFocusStops(dense));
    if (!shift) throw new Error('dense fixture must produce a shift');
    expect(shift.miles).toBeGreaterThan(1090);
    expect(shift.miles).toBeLessThan(1130);
    expect(formatMiles({ miles: shift.miles })).toBe('1,110');
    expect(shift.closingMiles).toBeGreaterThan(125);
    expect(shift.closingMiles).toBeLessThan(150);
    expect(formatMiles({ miles: shift.closingMiles })).toBe('140');
    expect(shift.km).toBe(Math.round(shift.miles * 1.609344));
  });

  test('distance between identical points is zero and one degree of latitude is about 69 miles', () => {
    expect(distanceMiles({ lat: 31, lon: -90 }, { lat: 31, lon: -90 })).toBe(0);
    const oneDegree = distanceMiles({ lat: 30, lon: -90 }, { lat: 31, lon: -90 });
    expect(oneDegree).toBeGreaterThan(68.5);
    expect(oneDegree).toBeLessThan(69.6);
  });

  test('sparse data has no shift summary', () => {
    expect(getShiftSummary([])).toBeNull();
    expect(getShiftSummary(getFocusStops(dense).slice(0, 1))).toBeNull();
  });
});

describe('month, hazard, and convective-season derivations', () => {
  test('dense peak month is May with April as runner-up and no empty months', () => {
    expect(getPeakMonth(dense)).toEqual({
      peak: { month: 4, count: 9 },
      leaders: [{ month: 4, count: 9 }],
      runnerUp: { month: 3, count: 8 },
      quietMonths: 0,
      activeMonths: 12,
    });
  });

  test('sparse peak month is May with March second and ten empty months', () => {
    expect(getPeakMonth(sparse)).toEqual({
      peak: { month: 4, count: 2 },
      leaders: [{ month: 4, count: 2 }],
      runnerUp: { month: 2, count: 1 },
      quietMonths: 10,
      activeMonths: 2,
    });
    expect(getActiveMonthCount(sparse)).toBe(2);
  });

  test('years with no forecasts have no peak month', () => {
    const empty = sparse.months.map((month) => ({ ...month, forecasts: 0 }));
    expect(getPeakMonth({ ...sparse, months: empty })).toBeNull();
    expect(getActiveMonthCount(dense)).toBe(12);
  });

  test('hazard mix sorts from largest to smallest and stays null when unrecorded', () => {
    expect(getHazardSlices(dense)?.map((slice) => [slice.key, slice.share])).toEqual([
      ['hail', 42],
      ['wind', 31],
      ['tornado', 27],
    ]);
    expect(getHazardSlices(sparse)).toBeNull();
  });

  test('convective window is April to July for both samples', () => {
    expect([...CONVECTIVE_WINDOW_MONTHS]).toEqual([3, 4, 5, 6]);
    expect(MONTH_NAMES[CONVECTIVE_WINDOW_MONTHS[0]]).toBe('April');
    expect(MONTH_NAMES[CONVECTIVE_WINDOW_MONTHS[3]]).toBe('July');
  });

  test.each([
    {
      name: 'dense',
      data: dense,
      months: [['Apr', 8], ['May', 9], ['Jun', 7], ['Jul', 3]],
      total: 27,
      share: 56,
      peak: ['May', 9],
    },
    {
      name: 'sparse',
      data: sparse,
      months: [['Apr', 0], ['May', 2], ['Jun', 0], ['Jul', 0]],
      total: 2,
      share: 67,
      peak: ['May', 2],
    },
  ])('$name convective window holds only the April to July counts', ({ data, months, total, share, peak }) => {
    const summary = windowSummary({ data });
    expect(summary.months).toEqual(months);
    expect(summary.window.total).toBe(total);
    expect(summary.window.sharePercent).toBe(share);
    expect(summary.peak).toEqual(peak);
  });

  test('deriveYear bundles the same values the scenes read', () => {
    const derived = deriveYear(dense);
    expect(derived.activeMonths).toBe(12);
    expect(derived.stops).toHaveLength(12);
    expect(derived.type.title).toBe('The Seasonal Drifter');
    expect(deriveYear(sparse).type.title).toBe('Fresh on the Map');
  });
});

describe('display formatters', () => {
  test('formats miles, degrees, and coordinates', () => {
    expect(formatMiles({ miles: 1108 })).toBe('1,110');
    expect(formatMiles({ miles: 137 })).toBe('140');
    expect(formatMiles({ miles: 0 })).toBe('0');
    expect(formatMiles({ miles: 4 })).toBe('0');
    expect(formatMiles({ miles: 5 })).toBe('10');
    expect(formatDegrees({ value: 14 })).toBe('14°');
    expect(formatDegrees({ value: 12.5 })).toBe('12.5°');
    expect(formatLat({ lat: 35.5 })).toBe('35.5°N');
    expect(formatLat({ lat: -12 })).toBe('12°S');
    expect(formatLon({ lon: -90 })).toBe('90°W');
  });

  test('formats months, counts, and lists', () => {
    expect(MONTH_NAMES[4]).toBe('May');
    expect(MONTH_SHORT[11]).toBe('Dec');
    expect(plural({ count: 1, singular: 'forecast' })).toBe('1 forecast');
    expect(plural({ count: 3, singular: 'forecast' })).toBe('3 forecasts');
    expect(joinWithAnd(['a', 'b', 'c'])).toBe('a, b and c');
    expect(joinWithAnd(['a', 'b'])).toBe('a and b');
  });
});
