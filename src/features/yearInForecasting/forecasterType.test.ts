/** Rules that pick the forecaster type. Every rule keys on usage or focus, never on grades. */
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import {
  FORECASTER_TYPE_RULES,
  getForecasterType,
  getForecasterTypeFacts,
  pickForecasterType,
  type ForecasterTypeFacts,
} from './forecasterType';

const baseFacts: ForecasterTypeFacts = {
  forecastCount: 20,
  activeMonths: 8,
  focusStops: 8,
  latSpan: 3,
  lonSpan: 3,
  peakMonth: { month: 4, count: 4, sharePercent: 20 },
};

describe('forecaster type picker', () => {
  test('dense sample is The Seasonal Drifter', () => {
    const result = getForecasterType(YEAR_IN_FORECASTING_FIXTURES.dense);
    expect(result.id).toBe('seasonal-drifter');
    expect(result.title).toBe('The Seasonal Drifter');
    expect(result.matchedIndex).toBe(1);
    expect(result.basis).toBe(
      'Monthly focus centres spanned 14° of latitude and 12° of longitude.',
    );
    expect(result.rule).toBe('Monthly focus centres span 8° or more of latitude or longitude.');
  });

  test('sparse sample is Fresh on the Map', () => {
    const result = getForecasterType(YEAR_IN_FORECASTING_FIXTURES.sparse);
    expect(result.id).toBe('fresh-on-the-map');
    expect(result.title).toBe('Fresh on the Map');
    expect(result.matchedIndex).toBe(0);
    expect(result.basis).toBe('Fewer than 8 forecasts on record (3 forecasts across 2 months).');
  });

  test('rule 1 wins below 8 forecasts even when the focus moved a lot', () => {
    const result = pickForecasterType({ ...baseFacts, forecastCount: 7, activeMonths: 12, latSpan: 30 });
    expect(result.id).toBe('fresh-on-the-map');
  });

  test('rule 2 needs at least 8 degrees of latitude or longitude span and at least two centres', () => {
    expect(pickForecasterType({ ...baseFacts, latSpan: 8 }).id).toBe('seasonal-drifter');
    expect(pickForecasterType({ ...baseFacts, lonSpan: 8 }).id).toBe('seasonal-drifter');
    expect(pickForecasterType({ ...baseFacts, latSpan: 7.9, lonSpan: 7.9, activeMonths: 10 }).id).toBe(
      'year-round-regular',
    );
    // A wide span with only one recorded centre cannot be a drift.
    expect(pickForecasterType({ ...baseFacts, focusStops: 1, latSpan: 20, activeMonths: 10 }).id).toBe(
      'year-round-regular',
    );
  });

  test('rule 3 catches steady years with forecasts in at least 10 months', () => {
    const result = pickForecasterType({
      ...baseFacts,
      activeMonths: 10,
      peakMonth: { month: 4, count: 9, sharePercent: 45 },
    });
    expect(result.id).toBe('year-round-regular');
    expect(result.basis).toBe('Forecasts in 10 of 12 months.');
  });

  test('rule 4 catches bursty years at 35 percent or more in one month', () => {
    expect(
      pickForecasterType({
        ...baseFacts,
        activeMonths: 9,
        peakMonth: { month: 5, count: 7, sharePercent: 35 },
      }).id,
    ).toBe('sprint-forecaster');
    expect(
      pickForecasterType({
        ...baseFacts,
        activeMonths: 9,
        peakMonth: { month: 5, count: 7, sharePercent: 35 },
      }).basis,
    ).toBe('June held 35% of the year\'s forecasts (7 of 20).');
  });

  test('rule 5 is the fallback below every threshold', () => {
    const result = pickForecasterType({
      ...baseFacts,
      activeMonths: 9,
      peakMonth: { month: 5, count: 6, sharePercent: 30 },
    });
    expect(result.id).toBe('rhythm-forecaster');
    expect(result.title).toBe('The Rhythm Forecaster');
    expect(result.basis).toBe('9 active months, with no single month above 35% of your forecasts.');
  });

  test('a year with no forecasts and no peak month still resolves safely', () => {
    const result = pickForecasterType({
      forecastCount: 0,
      activeMonths: 0,
      focusStops: 0,
      latSpan: 0,
      lonSpan: 0,
      peakMonth: null,
    });
    expect(result.id).toBe('fresh-on-the-map');
  });

  test('title facts only contain usage and focus inputs, never grades or skill signals', () => {
    const facts = getForecasterTypeFacts(YEAR_IN_FORECASTING_FIXTURES.dense);
    expect(Object.keys(facts).sort()).toEqual([
      'activeMonths',
      'focusStops',
      'forecastCount',
      'latSpan',
      'lonSpan',
      'peakMonth',
    ]);
    expect(facts).toEqual({
      forecastCount: 48,
      activeMonths: 12,
      focusStops: 12,
      latSpan: 14,
      lonSpan: 12,
      peakMonth: { month: 4, count: 9, sharePercent: 19 },
    });
    for (const rule of FORECASTER_TYPE_RULES) {
      expect(rule.rule.toLowerCase()).not.toMatch(/grade|accuracy|skill|hit|score/);
      expect(rule.basis(facts).toLowerCase()).not.toMatch(/grade|accuracy|skill|hit|score/);
    }
  });

  test('rules are ordered with the catch-all last', () => {
    expect(FORECASTER_TYPE_RULES.map((rule) => rule.id)).toEqual([
      'fresh-on-the-map',
      'seasonal-drifter',
      'year-round-regular',
      'sprint-forecaster',
      'rhythm-forecaster',
    ]);
    expect(FORECASTER_TYPE_RULES[FORECASTER_TYPE_RULES.length - 1].matches(baseFacts)).toBe(true);
  });
});
