import { formatShortCycleDate } from './cycleDate';

test('keeps the calendar day of a cycle date', () => {
  expect(formatShortCycleDate('2026-02-27')).toBe(new Date(2026, 1, 27).toLocaleDateString());
});
