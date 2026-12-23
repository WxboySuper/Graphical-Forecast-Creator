import type { RootState } from '.';
import { selectAutoCategoricalError } from './forecastSliceSelectors';

const stateFor = (currentDay: number) => ({
  forecast: { autoCategoricalError: 'boom', autoCategoricalErrorDay: 1, forecastCycle: { currentDay } },
}) as unknown as RootState;

describe('selectAutoCategoricalError', () => {
  it('shows the error only on the day it describes', () => {
    expect(selectAutoCategoricalError(stateFor(1))).toBe('boom');
    expect(selectAutoCategoricalError(stateFor(2))).toBeNull();
  });
});
