import { useSelector } from 'react-redux';
import { useAuth } from '../../../auth/AuthProvider';
import type { RootState } from '../../../store';
import { accountScope, loadGradeCards } from '../../../utils/verificationV2/gradeHistory';
import { loadForecastLedger } from '../../../utils/forecastLedger';
import { isWithinHistoryRetention } from '../../../utils/historyRetention';
import { getLocalCalendarDate } from '../../../utils/localDate';
import { buildYearData, type YearInForecastingData } from './buildYearData';
import type { ForecastLedgerEntry } from '../../../utils/forecastLedger';
import type { GradeCard } from '../../../types/forecastGrade';

export type YearInForecastingDataState =
  | { status: 'loading'; data: null }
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

/** Reads only the signed-in account's local report history. */
export const useYearInForecastingData = (year: number): YearInForecastingDataState => {
  const { status, user } = useAuth();
  const userId = status === 'signed_in' ? user?.uid : null;
  // Saved-cycle changes trigger a fresh read after save, delete, or startup ledger backfill.
  const savedCycles = useSelector((state: RootState) => state.forecast.savedCycles);
  void savedCycles;

  if (status === 'loading') return { status: 'loading', data: null };
  if (!userId) return { status: 'signed-out', data: null };
  const ledger = loadForecastLedger(userId).filter((entry) => isWithinHistoryRetention(entry.savedAt));
  const scope = accountScope('free', userId);
  const cards = loadGradeCards(scope);
  const report = buildYearData(ledger, cards, year);
  const hasHistory = report.forecastCount > 0 || report.gradedForecasts > 0;

  return hasHistory
    ? { status: 'ready', data: report }
    : { status: 'empty', data: report };
};
