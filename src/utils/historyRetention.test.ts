import { isWithinHistoryRetention } from './historyRetention';

const at = (iso: string): number => Date.parse(iso);

describe('history retention', () => {
  test('keeps 2026 history after the rolling window would have trimmed it', () => {
    expect(isWithinHistoryRetention('2026-01-02T12:00:00.000Z', at('2027-06-01T00:00:00.000Z'))).toBe(true);
    expect(isWithinHistoryRetention('2026-12-30T12:00:00.000Z', at('2029-01-01T00:00:00.000Z'))).toBe(true);
  });

  test('still trims other years after 396 days', () => {
    const now = at('2027-06-01T00:00:00.000Z');
    expect(isWithinHistoryRetention('2025-06-01T12:00:00.000Z', now)).toBe(false);
    expect(isWithinHistoryRetention('2027-05-01T12:00:00.000Z', now)).toBe(true);
  });

  test('never keeps an unreadable timestamp', () => {
    expect(isWithinHistoryRetention('not a date')).toBe(false);
  });
});
