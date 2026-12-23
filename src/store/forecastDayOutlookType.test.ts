/**
 * Day-switch drawing boundary: switching days must leave an outlook type the
 * new day allows, so a polygon drawn right after the switch is stored instead
 * of being dropped without feedback.
 */
import type { Feature, Polygon } from 'geojson';
import reducer, { addFeature, setActiveOutlookType, setActiveProbability, setForecastDay, toggleSignificant } from './forecastSlice';
import { getOutlookConstraints } from '../utils/outlookConstraints';
import * as exposure from '../config/productExposureSelectors';
import * as flags from '../config/flags';
import type { DayType } from '../types/outlooks';

const square = (offset: number): Feature<Polygon> => ({
  type: 'Feature',
  geometry: {
    type: 'Polygon',
    coordinates: [[[offset, offset], [offset + 1, offset], [offset + 1, offset + 1], [offset, offset + 1], [offset, offset]]],
  },
  properties: {},
});

const drawAfterSwitch = (day: DayType, activeType: Parameters<typeof setActiveOutlookType>[0]) => {
  let state = reducer(undefined, setForecastDay(1));
  state = reducer(state, setActiveOutlookType(activeType));
  state = reducer(state, setForecastDay(day));
  state = reducer(state, addFeature({ feature: square(0) }));
  return state;
};

describe('day switch keeps the active outlook type valid', () => {
  test.each([
    ['tornado', 4, 'day4-8'],
    ['tornado', 3, 'totalSevere'],
    ['categorical', 4, 'day4-8'],
  ] as const)('%s selected on day 1, switch to day %i resets to %s', (activeType, day, expected) => {
    let state = reducer(undefined, setForecastDay(1));
    state = reducer(state, setActiveOutlookType(activeType));
    state = reducer(state, setForecastDay(day));

    expect(state.drawingState.activeOutlookType).toBe(expected);
    expect(getOutlookConstraints(day).outlookTypes).toContain(state.drawingState.activeOutlookType);
  });

  test('a polygon drawn on day 4 after a tornado selection is stored, not dropped', () => {
    const state = drawAfterSwitch(4, 'tornado');
    const day4 = state.forecastCycle.days[4]?.data;

    expect(day4?.['day4-8']?.get('15%')?.length).toBe(1);
    expect(day4?.tornado?.size ?? 0).toBe(0);
  });

  test('a polygon drawn on day 3 after a tornado selection is stored as total severe', () => {
    const state = drawAfterSwitch(3, 'tornado');
    const day3 = state.forecastCycle.days[3]?.data;

    expect(day3?.totalSevere?.get('5%')?.length).toBe(1);
  });

  test('a significant flag from the previous day does not carry into the fallback type', () => {
    let state = reducer(undefined, setForecastDay(1));
    state = reducer(state, setActiveOutlookType('tornado'));
    state = reducer(state, setActiveProbability('10%'));
    state = reducer(state, toggleSignificant());
    expect(state.drawingState.isSignificant).toBe(true);

    state = reducer(state, setForecastDay(3));
    expect(state.drawingState.activeOutlookType).toBe('totalSevere');
    expect(state.drawingState.isSignificant).toBe(false);
  });

  test('a valid type is kept when switching between day 1 and day 2', () => {
    let state = reducer(undefined, setForecastDay(1));
    state = reducer(state, setActiveOutlookType('wind'));
    state = reducer(state, setForecastDay(2));

    expect(state.drawingState.activeOutlookType).toBe('wind');
  });

  test('the fallback skips a hazard that this build target hides', () => {
    const spy = jest.spyOn(exposure, 'isOutlookTypeExposed').mockImplementation((type) => type !== 'tornado');
    let state = reducer(undefined, setForecastDay(3));
    state = reducer(state, setForecastDay(1));
    spy.mockRestore();

    expect(state.drawingState.activeOutlookType).toBe('wind');
  });

  test('switching from Day 3 to Day 1 in emergency mode falls back to categorical, not a hidden type', () => {
    // Emergency mode: every outlook flag is off, so the exposure helpers see no exposed hazard.
    const spy = jest.spyOn(flags, 'flag').mockReturnValue(false);
    let state = reducer(undefined, setForecastDay(3));
    state = reducer(state, setActiveOutlookType('totalSevere'));
    state = reducer(state, setForecastDay(1));
    spy.mockRestore();

    expect(state.drawingState.activeOutlookType).toBe('categorical');
  });
});
