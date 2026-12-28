/**
 * Account forecast history: which forecasts the account still has, counted once
 * per workspace and forecast date across the device ledger and cloud cycles.
 */
import { combineAccountForecasts, combineLifetimeTotals, cloudForecasts, readDeviceForecasts } from './accountForecastHistory';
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
    const cloud = cloudForecasts([cloudCycle('2026-03-02')]);
    const totals = combineLifetimeTotals({
      base: { forecasts: 0, cycles: 0 },
      openForecast: { key: 'severe|2026-04-01', forecastDays: 0 },
      deviceKeys: new Set(device.map((forecast) => forecast.key)),
      sightings: cloud,
    });

    expect(device).toEqual([]);
    expect(totals).toEqual({ forecasts: 2, cycles: 1 });
  });

  describe('lifetime totals', () => {
    const none = { key: 'severe|2026-04-01', forecastDays: 0 };
    const sighting = (key: string, forecastDays: number) => ({ key, forecastDays });

    test('adds a cloud copy with no device copy once, with its days', () => {
      const totals = combineLifetimeTotals({
        base: { forecasts: 40, cycles: 10 },
        openForecast: none,
        deviceKeys: new Set(),
        sightings: [sighting('severe|2026-03-02', 3), sighting('severe|2026-03-09', 2)],
      });

      expect(totals).toEqual({ forecasts: 45, cycles: 12 });
    });

    test('does not add a cloud copy again when the device already holds the forecast', () => {
      const totals = combineLifetimeTotals({
        base: { forecasts: 3, cycles: 1 },
        openForecast: none,
        deviceKeys: new Set(['severe|2026-03-02']),
        sightings: [sighting('severe|2026-03-02', 3)],
      });

      expect(totals).toEqual({ forecasts: 3, cycles: 1 });
    });

    test('counts the open forecast once when its cloud copy has the same date', () => {
      const totals = combineLifetimeTotals({
        base: { forecasts: 0, cycles: 0 },
        openForecast: { key: 'severe|2026-03-02', forecastDays: 2 },
        deviceKeys: new Set(),
        sightings: [sighting('severe|2026-03-02', 2)],
      });

      expect(totals).toEqual({ forecasts: 2, cycles: 1 });
    });

    test('an open forecast with more days than its cloud copy keeps its own days', () => {
      const totals = combineLifetimeTotals({
        base: { forecasts: 0, cycles: 0 },
        openForecast: { key: 'severe|2026-03-02', forecastDays: 4 },
        deviceKeys: new Set(),
        sightings: [sighting('severe|2026-03-02', 2)],
      });

      expect(totals).toEqual({ forecasts: 4, cycles: 1 });
    });

    test('an open forecast already saved on the device adds nothing', () => {
      const totals = combineLifetimeTotals({
        base: { forecasts: 3, cycles: 1 },
        openForecast: { key: 'severe|2026-03-02', forecastDays: 1 },
        deviceKeys: new Set(['severe|2026-03-02']),
        sightings: [],
      });

      expect(totals).toEqual({ forecasts: 3, cycles: 1 });
    });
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
