import { DENSE_FIXTURE, SPARSE_FIXTURE, getForecasterTitle } from './fixtures';

describe('Year in Forecasting forecaster titles', () => {
  test('uses activity alone for a small sample', () => {
    expect(getForecasterTitle(SPARSE_FIXTURE)).toEqual({
      title: 'The early observer',
      reason: 'Based on 3 forecasts. This title reflects activity only, not forecasting skill.',
    });
  });

  test('uses the leading hazard when its share reaches 40 percent', () => {
    expect(getForecasterTitle(DENSE_FIXTURE).title).toBe('The hail watcher');
  });

  test('uses a mix title when no hazard reaches 40 percent', () => {
    expect(getForecasterTitle({ ...DENSE_FIXTURE, hazardMix: { Hail: 39, Wind: 34, Tornado: 27 } }).title).toBe('The all-hazards observer');
  });
});
