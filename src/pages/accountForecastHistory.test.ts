/**
 * Account forecast history: which forecasts the account still has, counted once
 * per workspace and forecast date across the device ledger and cloud cycles.
 */
import { combineAccountForecasts, cloudForecasts, readDeviceForecasts } from './accountForecastHistory';
import { getForecastLedgerStorageKey } from '../utils/forecastLedger';

const USER_ID = 'user-1';

const ledgerEntry = (date: string, savedAt: string, { workspaceId = 'severe', withDays = true } = {}) => ({
  date,
  workspaceId,
  savedAt,
  days: withDays ? { 1: { outlooks: 1, hazards: { tornado: [-97, 35] } } } : {},
});

const cloudCycle = (cycleDate: string, { workspaceId, forecastDays = 2 }: { workspaceId?: 'severe' | 'winter'; forecastDays?: number } = {}) => ({
  id: `${cycleDate}-${workspaceId ?? 'legacy'}`,
  cycleDate,
  workspaceId,
  updatedAt: `${cycleDate}T18:00:00.000Z`,
  createdAt: `${cycleDate}T18:00:00.000Z`,
  forecastDays,
});

const storeLedger = (entries: unknown[]) => {
  localStorage.setItem(getForecastLedgerStorageKey(USER_ID), JSON.stringify(entries));
};

beforeEach(() => {
  localStorage.clear();
});

describe('account forecast history', () => {
  test('counts a forecast saved on the device and in the cloud once', () => {
    storeLedger([ledgerEntry('2026-03-02', '2026-03-02T12:00:00.000Z')]);
    const history = combineAccountForecasts(
      readDeviceForecasts(USER_ID, []),
      cloudForecasts([cloudCycle('2026-03-02')]),
    );

    expect(history.countsByDate.get('2026-03-02')).toBe(1);
    expect(history.cloudOnly).toEqual([]);
  });

  test('counts different workspaces on the same date as separate forecasts', () => {
    storeLedger([ledgerEntry('2026-03-02', '2026-03-02T12:00:00.000Z', { workspaceId: 'winter' })]);
    const history = combineAccountForecasts(
      readDeviceForecasts(USER_ID, []),
      cloudForecasts([cloudCycle('2026-03-02', { workspaceId: 'severe' })]),
    );

    expect(history.countsByDate.get('2026-03-02')).toBe(2);
  });

  test('treats a legacy cloud cycle with no workspace as a severe forecast', () => {
    storeLedger([ledgerEntry('2026-03-02', '2026-03-02T12:00:00.000Z')]);
    const history = combineAccountForecasts(
      readDeviceForecasts(USER_ID, []),
      cloudForecasts([cloudCycle('2026-03-02', { workspaceId: undefined })]),
    );

    expect(history.countsByDate.get('2026-03-02')).toBe(1);
  });

  test('reports cloud-only copies with their outlook days for the device totals', () => {
    storeLedger([ledgerEntry('2026-03-02', '2026-03-02T12:00:00.000Z')]);
    const history = combineAccountForecasts(
      readDeviceForecasts(USER_ID, []),
      cloudForecasts([cloudCycle('2026-03-02'), cloudCycle('2026-03-09', { forecastDays: 3 })]),
    );

    expect(history.cloudOnly.map(({ date, forecastDays }) => ({ date, forecastDays }))).toEqual([
      { date: '2026-03-09', forecastDays: 3 },
    ]);
  });

  test('a later cleared save removes the device copy, so the cloud copy still counts', () => {
    storeLedger([ledgerEntry('2026-03-02', '2026-03-02T12:00:00.000Z')]);
    const cleared = [{
      id: 'cleared',
      timestamp: '2026-03-03T12:00:00.000Z',
      cycleDate: '2026-03-02',
      workspaceId: 'severe',
      stats: { forecastDays: 0, totalOutlooks: 0, totalFeatures: 0 },
      forecastCycle: { cycleDate: '2026-03-02', currentDay: 1, days: {} },
    }];
    const device = readDeviceForecasts(USER_ID, cleared as never);
    const history = combineAccountForecasts(device, cloudForecasts([cloudCycle('2026-03-02')]));

    expect(device).toEqual([]);
    expect(history.cloudOnly).toHaveLength(1);
  });

  test('a blank cloud save with no forecast days, outlooks or features is not forecast activity', () => {
    const blank = { ...cloudCycle('2026-03-02', { forecastDays: 0 }), totalOutlooks: 0, totalFeatures: 0 };
    const history = combineAccountForecasts(readDeviceForecasts(USER_ID, []), cloudForecasts([blank]));

    expect(history.forecasts).toEqual([]);
    expect(history.countsByDate.size).toBe(0);
  });

  test('ignores ledger entries outside the retention window and cloud cycles without a date', () => {
    storeLedger([ledgerEntry('2019-01-01', '2019-01-01T12:00:00.000Z')]);
    const history = combineAccountForecasts(
      readDeviceForecasts(USER_ID, []),
      cloudForecasts([{ id: 'no-date', forecastDays: 4 } as never]),
    );

    expect(history.forecasts).toEqual([]);
    expect(history.countsByDate.size).toBe(0);
  });
});
