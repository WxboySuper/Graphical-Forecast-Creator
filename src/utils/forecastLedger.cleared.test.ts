import { clearedForecastEntries } from './forecastLedger';

test('marks a forecast whose latest save holds nothing', () => {
  const cycle = { id: 'a', timestamp: '2026-04-13T10:00:00.000Z', cycleDate: '2026-04-12', workspaceId: 'severe', forecastCycle: { days: {} } };
  expect(clearedForecastEntries([cycle as unknown as Parameters<typeof clearedForecastEntries>[0][number]])).toEqual([
    { date: '2026-04-12', workspaceId: 'severe', savedAt: '2026-04-13T10:00:00.000Z', days: {} },
  ]);
});
