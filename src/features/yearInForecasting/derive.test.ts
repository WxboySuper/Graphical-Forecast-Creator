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
import { resolveDataSetId, YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import {
  formatDegrees,
  formatLat,
  formatLon,
  formatMiles,
  joinWithAnd,
  joinWithOxfordAnd,
  monthName,
  monthShort,
  plural,
} from './format';
import { deriveYear } from './model';

const dense = YEAR_IN_FORECASTING_FIXTURES.dense;
const sparse = YEAR_IN_FORECASTING_FIXTURES.sparse;

describe('Year in Forecasting fixtures', () => {
  test('dense sample matches the brief exactly', () => {
    expect(dense.year).toBe(2026);
    expect(dense.forecastCount).toBe(48);
    expect(dense.forecastDays).toBe(96);
    expect(dense.longestStreakDays).toBe(6);
    expect(dense.hazardMix).toEqual({ hail: 42, wind: 31, tornado: 27 });
    expect(dense.gradedForecasts).toBe(18);
    expect(dense.bestGradedDay).toEqual({ month: 4, day: 19, grade: 'A-', hazard: 'hail' });
  });

  test('dense monthly counts sum to the year total and carry all twelve focus centres', () => {
    expect(dense.months.map((month) => month.forecasts)).toEqual([1, 2, 4, 8, 9, 7, 3, 2, 3, 4, 3, 2]);
    expect(dense.months.reduce((sum, month) => sum + month.forecasts, 0)).toBe(48);
    expect(dense.months.map((month) => month.focusCentre)).toEqual([
      { lat: 31, lon: -90 },
      { lat: 31.5, lon: -92 },
      { lat: 32, lon: -91 },
      { lat: 34, lon: -95 },
      { lat: 35.5, lon: -97.5 },
      { lat: 40, lon: -99 },
      { lat: 45, lon: -100 },
      { lat: 44, lon: -93 },
      { lat: 41, lon: -90 },
      { lat: 36, lon: -95 },
      { lat: 33, lon: -89 },
      { lat: 32, lon: -88 },
    ]);
  });

  test('sparse sample matches the brief and leaves unrecorded fields empty, never zero-filled', () => {
    expect(sparse.forecastCount).toBe(3);
    expect(sparse.forecastDays).toBe(5);
    expect(sparse.longestStreakDays).toBe(1);
    expect(sparse.gradedForecasts).toBe(0);
    expect(sparse.hazardMix).toBeNull();
    expect(sparse.bestGradedDay).toBeNull();
    expect(sparse.months.map((month) => month.forecasts)).toEqual([0, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0, 0]);
    expect(sparse.months.every((month) => month.focusCentre === null)).toBe(true);
  });

  test('data set and voice query values resolve safely', () => {
    expect(resolveDataSetId('sparse')).toBe('sparse');
    expect(resolveDataSetId('dense')).toBe('dense');
    expect(resolveDataSetId(null)).toBe('dense');
    expect(resolveDataSetId('anything-else')).toBe('dense');
  });
});

describe('focus trail derivations', () => {
  test('dense stops follow calendar order and the span covers 14 degrees of latitude and 12 of longitude', () => {
    const stops = getFocusStops(dense);
    expect(stops).toHaveLength(12);
    expect(stops.map((stop) => stop.month)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const span = getFocusSpan(stops);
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
    expect(shift?.from.month).toBe(0);
    expect(shift?.to.month).toBe(6);
    expect(shift?.dLat).toBe(14);
    expect(shift?.dLon).toBe(-10);
    expect(shift?.miles).toBeGreaterThan(1090);
    expect(shift?.miles).toBeLessThan(1130);
    expect(formatMiles(shift?.miles ?? 0)).toBe('1,110');
    expect(shift?.closingTo.month).toBe(11);
    expect(shift?.closingMiles).toBeGreaterThan(125);
    expect(shift?.closingMiles).toBeLessThan(150);
    expect(formatMiles(shift?.closingMiles ?? 0)).toBe('140');
    expect(shift?.km).toBe(Math.round((shift?.miles ?? 0) * 1.609344));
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
    const peak = getPeakMonth(dense);
    expect(peak).toEqual({
      peak: { month: 4, count: 9 },
      runnerUp: { month: 3, count: 8 },
      quietMonths: 0,
      activeMonths: 12,
    });
  });

  test('sparse peak month is May with March second and ten empty months', () => {
    expect(getPeakMonth(sparse)).toEqual({
      peak: { month: 4, count: 2 },
      runnerUp: { month: 2, count: 1 },
      quietMonths: 10,
      activeMonths: 2,
    });
    expect(getActiveMonthCount(sparse)).toBe(2);
  });

  test('years with no forecasts have no peak month', () => {
    expect(getPeakMonth({ ...sparse, months: sparse.months.map((month) => ({ ...month, forecasts: 0 })) })).toBeNull();
    expect(getActiveMonthCount(dense)).toBe(12);
  });

  test('hazard mix sorts from largest to smallest and stays null when unrecorded', () => {
    expect(getHazardSlices(dense)).toEqual([
      { key: 'hail', share: 42 },
      { key: 'wind', share: 31 },
      { key: 'tornado', share: 27 },
    ]);
    expect(getHazardSlices(sparse)).toBeNull();
  });

  test('convective placeholder window is March to June and holds 28 of 48 dense forecasts', () => {
    expect([...CONVECTIVE_WINDOW_MONTHS]).toEqual([2, 3, 4, 5]);
    const window = getConvectiveWindow(dense);
    expect(window.months).toEqual([
      { month: 2, count: 4 },
      { month: 3, count: 8 },
      { month: 4, count: 9 },
      { month: 5, count: 7 },
    ]);
    expect(window.total).toBe(28);
    expect(window.sharePercent).toBe(58);
    expect(window.peak).toEqual({ month: 4, count: 9 });
  });

  test('convective window for sparse data holds all three forecasts without inventing others', () => {
    const window = getConvectiveWindow(sparse);
    expect(window.months).toEqual([
      { month: 2, count: 1 },
      { month: 3, count: 0 },
      { month: 4, count: 2 },
      { month: 5, count: 0 },
    ]);
    expect(window.total).toBe(3);
    expect(window.sharePercent).toBe(100);
    expect(window.peak).toEqual({ month: 4, count: 2 });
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
  test('formats numbers, coordinates, months, and lists', () => {
    expect(formatMiles(1108)).toBe('1,110');
    expect(formatMiles(137)).toBe('140');
    expect(formatDegrees(14)).toBe('14°');
    expect(formatDegrees(12.5)).toBe('12.5°');
    expect(formatLat(35.5)).toBe('35.5°N');
    expect(formatLat(-12)).toBe('12°S');
    expect(formatLon(-90)).toBe('90°W');
    expect(monthName(4)).toBe('May');
    expect(monthShort(11)).toBe('Dec');
    expect(plural(1, 'forecast')).toBe('1 forecast');
    expect(plural(3, 'forecast')).toBe('3 forecasts');
    expect(joinWithAnd(['a', 'b', 'c'])).toBe('a, b and c');
    expect(joinWithOxfordAnd(['a', 'b', 'c'])).toBe('a, b, and c');
  });
});
