import { mergeYearLedger, personalHistoryStatus } from './personalHistory';
import type { ForecastLedgerEntry } from '../../../utils/forecastLedger';

const entry = (savedAt: string, workspaceId: ForecastLedgerEntry['workspaceId'] = 'severe'): ForecastLedgerEntry => ({
  date: '2026-05-10', savedAt, workspaceId, days: { 1: { outlooks: 1, hazards: {} } },
});

test('merges workspace and date once, using the newest complete snapshot regardless of source order', () => {
  const old = entry('2026-05-10T12:00:00Z');
  const recent = { ...entry('2026-05-10T18:00:00Z'), days: { 2: { outlooks: 2, hazards: {} } } };
  expect(mergeYearLedger([recent, old], [old, entry(old.savedAt, 'custom')], 2026)).toEqual([recent, entry(old.savedAt, 'custom')]);
  expect(mergeYearLedger([old], [recent], 2026)).toEqual([recent]);
  expect(mergeYearLedger([old], [{ ...recent, date: '2025-05-10' }], 2026)).toEqual([old]);
});

test.each([
  [0, 0, [], false, false, 'empty'],
  [1, 0, [], false, false, 'ready'],
  [0, 1, [], false, false, 'ready'],
  [0, 0, [{ label: 'Cloud saves', value: 1 }], false, false, 'ready'],
  [1, 0, [], true, false, 'loading'],
  [0, 0, [], false, true, 'error'],
  [1, 0, [], false, true, 'ready'],
] as const)('gates from all sources (%s, %s)', (forecastCount, gradedForecasts, accountTotals, loading, failed, expected) => {
  expect(personalHistoryStatus({ forecastCount, gradedForecasts, accountTotals }, loading, failed)).toBe(expected);
});
