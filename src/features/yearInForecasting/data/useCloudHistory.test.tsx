import { act, renderHook, waitFor } from '@testing-library/react';
import { listCloudCycles, loadCloudCycle } from '../../../lib/cloudCyclesService';
import { cloudLedgerEntry, readCloudHistory, useCloudHistory } from './useCloudHistory';
import { mergeYearLedger } from './personalHistory';
import type { CloudCycle } from '../../../types/cloudCycles';

jest.mock('../../../lib/cloudCyclesService', () => ({ listCloudCycles: jest.fn(), loadCloudCycle: jest.fn() }));
jest.mock('../../../lib/localTestAccount', () => ({ readLocalTestAccount: () => null }));

const cycle = (id = 'one', cycleDate = '2026-05-10'): CloudCycle => ({
  id, userId: 'test-user', label: 'Invented forecast', cycleDate, workspaceId: 'severe',
  createdAt: '2026-05-10T12:00:00Z', updatedAt: '2026-05-10T18:00:00Z',
  forecastDays: 1, totalOutlooks: 0, totalFeatures: 0, isReadOnly: true,
  payload: { version: '1.0.0', type: 'forecast-cycle', timestamp: '2026-05-10T18:00:00Z', forecastCycle: {
    currentDay: 1, cycleDate, days: { 1: { day: 1, data: {}, metadata: {
      issueDate: cycleDate, validDate: cycleDate, issuanceTime: '12:00', lowProbabilityOutlooks: ['hail'],
    } } },
  } },
});

beforeEach(() => { jest.clearAllMocks(); });

test('reads only requested-year payloads, uses the ledger builder, and writes no browser state', async () => {
  jest.mocked(listCloudCycles).mockResolvedValue({ success: true, data: [cycle(), cycle('old', '2025-01-01')] });
  jest.mocked(loadCloudCycle).mockResolvedValue({ success: true, data: cycle() });
  const write = jest.spyOn(Storage.prototype, 'setItem');
  const result = await readCloudHistory('test-user', 2026);
  expect(loadCloudCycle).toHaveBeenCalledTimes(1);
  expect(loadCloudCycle).toHaveBeenCalledWith({ userId: 'test-user', cycleId: 'one' });
  expect(result.entries[0]).toMatchObject({ date: '2026-05-10', workspaceId: 'severe', days: { 1: { outlooks: 0 } } });
  expect(result.failed).toBe(false);
  expect(write).not.toHaveBeenCalled();
  write.mockRestore();
});

test('keeps successful cloud copies when another payload cannot be read', async () => {
  jest.mocked(listCloudCycles).mockResolvedValue({ success: true, data: [cycle(), cycle('bad')] });
  jest.mocked(loadCloudCycle).mockResolvedValueOnce({ success: true, data: cycle() }).mockRejectedValueOnce(new Error('offline'));
  const result = await readCloudHistory('test-user', 2026);
  expect(result.entries).toHaveLength(1);
  expect(result.failed).toBe(true);
});

test('a newer cleared cloud copy removes an older local forecast', async () => {
  const cleared = cycle();
  cleared.payload = { version: '1.0.0', type: 'forecast-cycle', timestamp: cleared.updatedAt,
    forecastCycle: { days: {}, currentDay: 1, cycleDate: cleared.cycleDate } };
  jest.mocked(listCloudCycles).mockResolvedValue({ success: true, data: [cleared] });
  jest.mocked(loadCloudCycle).mockResolvedValue({ success: true, data: cleared });
  const result = await readCloudHistory('test-user', 2026);
  expect(mergeYearLedger([{ date: cleared.cycleDate, workspaceId: 'severe', savedAt: cleared.createdAt,
    days: { 1: { outlooks: 1, hazards: {} } } }], result.entries, 2026)).toEqual([]);
});

test('does not expose a late response belonging to the previous account', async () => {
  let finish!: (value: Awaited<ReturnType<typeof listCloudCycles>>) => void;
  jest.mocked(listCloudCycles).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce({ success: true, data: [] });
  const { result, rerender } = renderHook(({ user }) => useCloudHistory(user, 2026), { initialProps: { user: 'first' } });
  expect(result.current.loading).toBe(true);
  rerender({ user: 'second' });
  await waitFor(() => expect(result.current.loading).toBe(false));
  await act(async () => { finish({ success: false }); });
  expect(result.current.failed).toBe(false);
  expect(result.current.entries).toEqual([]);
});

test('fixture mode does not request cloud data', () => {
  const { result } = renderHook(() => useCloudHistory('fixture', 2026, false));
  expect(result.current.loading).toBe(false);
  expect(listCloudCycles).not.toHaveBeenCalled();
});


test('counts a drawn Winter cycle without inventing numbered outlook days', () => {
  const winter: CloudCycle = { ...cycle(), workspaceId: 'winter', payload: {
    schemaVersion: 1, workspaceId: 'winter', forecast: {
      title: 'Invented winter forecast', amountUnit: 'inches', windows: [], layers: [], timeline: [], discussion: '',
      areas: [{ id: 'area', layerId: 'snow', windowId: null, categoryId: null, threshold: 10,
        createdAt: '2026-05-10T12:00:00Z', updatedAt: '2026-05-10T18:00:00Z',
        geometry: { type: 'Polygon', coordinates: [[[-99, 39], [-98, 39], [-98, 40], [-99, 39]]] } }],
    },
  } };
  const entry = cloudLedgerEntry(winter);
  expect(entry).toMatchObject({ workspaceId: 'winter', forecastOnly: true, days: {} });
  expect(mergeYearLedger([], [entry], 2026)).toHaveLength(1);
});

test('a renamed cloud copy keeps the save time of its contents', () => {
  expect(cloudLedgerEntry({ ...cycle(), updatedAt: '2026-08-01T00:00:00Z' }).savedAt).toBe('2026-05-10T18:00:00Z');
});
