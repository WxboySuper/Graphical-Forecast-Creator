import { useUserMetrics } from '../../../metrics/useUserMetrics';
import { isFixtureDataEnabled } from '../reviewTools';
import { useCloudHistory } from './useCloudHistory';
import { accountTotalsFromMetrics, mergeYearLedger, personalHistoryStatus } from './personalHistory';
import { useSelector } from 'react-redux';
import { useAuth } from '../../../auth/AuthProvider';
import type { RootState } from '../../../store';
import { accountScope, loadGradeCards } from '../../../utils/verificationV2/gradeHistory';
import { clearedForecastEntries, loadForecastLedger } from '../../../utils/forecastLedger';
import { isWithinHistoryRetention } from '../../../utils/historyRetention';
import { getLocalCalendarDate } from '../../../utils/localDate';
import { buildYearData, type YearInForecastingData } from './buildYearData';
import type { ForecastLedgerEntry } from '../../../utils/forecastLedger';
import type { GradeCard } from '../../../types/forecastGrade';

export type YearInForecastingDataState =
  | { status: 'loading' | 'error'; data: null }
  | { status: 'signed-out'; data: null }
  | { status: 'empty'; data: YearInForecastingData }
  | { status: 'ready'; data: YearInForecastingData };

const getCardDate = (card: GradeCard): string | null => {
  if (card.reportDate && /^\d{4}-\d{2}-\d{2}$/.test(card.reportDate)) return card.reportDate;
  if (Number.isFinite(Date.parse(card.createdAt))) return getLocalCalendarDate(new Date(card.createdAt));
  return null;
};

const getLedgerYear = (entry: ForecastLedgerEntry): number | null => {
  if (!isWithinHistoryRetention(entry.savedAt)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return null;
  return Number(entry.date.slice(0, 4));
};

const getGradedCardYear = (card: GradeCard): number | null => {
  if (card.grade === null || !card.letter) return null;
  const date = getCardDate(card);
  return date ? Number(date.slice(0, 4)) : null;
};

/** Returns calendar years represented by either retained local history source, newest first. */
export const getAvailableYears = (
  ledger: ForecastLedgerEntry[],
  gradeCards: GradeCard[],
): number[] => {
  const years = new Set<number>();
  ledger.forEach((entry) => {
    const year = getLedgerYear(entry);
    if (year !== null) years.add(year);
  });
  gradeCards.forEach((card) => {
    const year = getGradedCardYear(card);
    if (year !== null) years.add(year);
  });
  return Array.from(years).sort((a, b) => b - a);
};

const readLocalHistory = (userId: string): { ledger: ForecastLedgerEntry[]; cards: GradeCard[]; failed: boolean } => {
  let ledger: ForecastLedgerEntry[] = [];
  let cards: GradeCard[] = [];
  let failed = false;
  try { ledger = loadForecastLedger(userId, true).filter((entry) => isWithinHistoryRetention(entry.savedAt)); }
  catch { failed = true; }
  try { cards = loadGradeCards(accountScope('free', userId), true); }
  catch { failed = true; }
  return { ledger, cards, failed };
};

type AccountSources = { cleared: ForecastLedgerEntry[]; cloud: ReturnType<typeof useCloudHistory>; metrics: ReturnType<typeof useUserMetrics> };

const sourceNotesFor = (localFailed: boolean, cloudFailed: boolean, metricsFailed: boolean): string[] => [
  ...(localFailed ? ['Some local history could not be read.'] : []),
  ...(cloudFailed ? ['Some cloud history could not be read. Showing the history available.'] : []),
  ...(metricsFailed ? ['All-time account totals could not be read.'] : []),
];

const buildAccountState = (userId: string, year: number, { cleared, cloud, metrics }: AccountSources): YearInForecastingDataState => {
  const { ledger, cards, failed: localFailed } = readLocalHistory(userId);
  const report = buildYearData(mergeYearLedger([...ledger, ...cleared], cloud.entries, year), cards, year);
  const metricsFailed = Boolean(metrics.error);
  report.accountTotals = accountTotalsFromMetrics(metrics.metrics);
  report.sourceNotes = sourceNotesFor(localFailed, cloud.failed, metricsFailed);
  const failed = [localFailed, cloud.failed, metricsFailed].includes(true);
  const result = personalHistoryStatus({ data: report, loading: cloud.loading || metrics.loading, failed });
  if (result === 'loading' || result === 'error') return { status: result, data: null };
  return { status: result, data: report };
};

/** Combines account-scoped read-only history; source failures never imply an empty account. */
export const useYearInForecastingData = (year: number): YearInForecastingDataState => {
  const { status, user } = useAuth();
  const userId = status === 'signed_in' ? user?.uid : null;
  const fixtureMode = isFixtureDataEnabled();
  const cloud = useCloudHistory(userId, year, !fixtureMode);
  const metrics = useUserMetrics({ enabled: !fixtureMode });
  // Saved-cycle changes trigger a fresh read after save, delete, or startup ledger backfill.
  const savedCycles = useSelector((state: RootState) => state.forecast.savedCycles);

  if (status === 'loading') return { status: 'loading', data: null };
  if (!userId) return { status: 'signed-out', data: null };
  if (fixtureMode) return { status: 'empty', data: buildYearData([], [], year) };
  return buildAccountState(userId, year, { cleared: clearedForecastEntries(savedCycles), cloud, metrics });
};
