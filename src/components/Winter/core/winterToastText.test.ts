import { WINTER_TOAST_NAME_LIMIT, toastName } from './winterToastText';

describe('toastName', () => {
  it('keeps a name that fits the toast limit as typed', () => {
    const name = 'Late snow band';
    expect(toastName(name)).toBe(name);
    const atLimit = 'a'.repeat(WINTER_TOAST_NAME_LIMIT);
    expect(toastName(atLimit)).toBe(atLimit);
  });

  it('cuts a longer name to the limit with an ellipsis', () => {
    const shortened = toastName('b'.repeat(400));
    expect(shortened.length).toBeLessThanOrEqual(WINTER_TOAST_NAME_LIMIT);
    expect(shortened.endsWith('…')).toBe(true);
  });
});
