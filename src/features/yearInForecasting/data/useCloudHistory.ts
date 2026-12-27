import { useEffect, useState } from 'react';
import { listCloudCycles, loadCloudCycle } from '../../../lib/cloudCyclesService';
import { buildLedgerEntry } from '../../../utils/forecastLedger';
import { deserializeForecast } from '../../../utils/fileUtils';
import { getForecastDataFromWorkspacePayload } from '../../../utils/forecastWorkspaceEnvelope';
import { isWinterWorkspaceSave } from '../../../utils/forecastWorkspacePersistence';
import type { RecapLedgerEntry } from './personalHistory';
import { readLocalTestAccount } from '../../../lib/localTestAccount';
import type { CloudCycle } from '../../../types/cloudCycles';

interface CloudHistory { entries: RecapLedgerEntry[]; loading: boolean; failed: boolean }

/** Renaming a cloud copy moves updatedAt, so prefer the time stamped into the saved contents. */
const contentSavedAt = (cycle: CloudCycle): string => {
  const stamp = (cycle.payload as { timestamp?: unknown }).timestamp;
  return typeof stamp === 'string' && Number.isFinite(Date.parse(stamp)) ? stamp : cycle.updatedAt;
};

/** Uses service reads directly: useCloudCycles.loadCycle also changes the open selection. */
export const cloudLedgerEntry = (cycle: CloudCycle): RecapLedgerEntry => {
  const identity = { date: cycle.cycleDate, workspaceId: cycle.workspaceId ?? 'severe', savedAt: contentSavedAt(cycle) };
  if (isWinterWorkspaceSave(cycle.payload)) return {
    ...identity, workspaceId: 'winter', days: {}, forecastOnly: cycle.payload.forecast.areas.length > 0,
  };
  return buildLedgerEntry({
    id: cycle.id, timestamp: identity.savedAt, cycleDate: cycle.cycleDate,
    workspaceId: cycle.workspaceId,
    forecastCycle: deserializeForecast(getForecastDataFromWorkspacePayload(cycle.payload)),
    stats: { forecastDays: cycle.forecastDays, totalOutlooks: cycle.totalOutlooks, totalFeatures: cycle.totalFeatures },
  }) ?? { ...identity, days: {} };
};

export const readCloudHistory = async (userId: string, year: number): Promise<CloudHistory> => {
  const listed = await listCloudCycles({ userId });
  if (!listed.success || !listed.data) return { entries: [], loading: false, failed: true };
  const results = await Promise.allSettled(listed.data.filter((cycle) => cycle.cycleDate.startsWith(`${year}-`)).map(async (metadata) => {
    const loaded = await loadCloudCycle({ userId, cycleId: metadata.id });
    if (!loaded.success || !loaded.data) throw new Error('Cloud history unavailable');
    return cloudLedgerEntry(loaded.data);
  }));
  return {
    entries: results.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []),
    loading: false,
    failed: results.some((result) => result.status === 'rejected'),
  };
};

const shouldSkipCloudHistory = (enabled: boolean, userId: string | null | undefined): boolean =>
  !enabled || !userId || Boolean(readLocalTestAccount());

const loadCloudHistoryState = (userId: string, year: number, owner: string, setState: (state: CloudHistory & { owner: string }) => void): (() => void) => {
  let active = true;
  void readCloudHistory(userId, year)
    .catch(() => ({ entries: [], loading: false, failed: true }))
    .then((result) => { if (active) setState({ ...result, owner }); });
  return () => { active = false; };
};

/** Discards late responses on account changes and never writes history or editor state. */
export const useCloudHistory = (userId: string | null | undefined, year: number, enabled = true): CloudHistory => {
  const [state, setState] = useState<CloudHistory & { owner: string }>({ entries: [], loading: true, failed: false, owner: '' });
  const owner = `${userId}:${year}`;
  const skip = shouldSkipCloudHistory(enabled, userId);
  useEffect(() => {
    if (skip || !userId) return;
    return loadCloudHistoryState(userId, year, owner, setState);
  }, [owner, skip, userId, year]);
  if (skip) return { entries: [], loading: false, failed: false };
  return state.owner === owner ? state : { entries: [], loading: true, failed: false };
};
