import type { ForecastLedgerEntry } from '../../../utils/forecastLedger';
import type { UserMetricsDocument } from '../../../metrics/useUserMetrics';

/** Winter forecasts have named windows rather than numbered outlook days. */
export type RecapLedgerEntry = ForecastLedgerEntry & { forecastOnly?: boolean };

export interface AccountTotal { label: string; value: number }

/** All counters count events, not distinct forecasts or documents. */
export const accountTotalsFromMetrics = (metrics: Partial<UserMetricsDocument>): AccountTotal[] => [
  { label: 'Active days', value: metrics.totalActiveDays ?? 0 },
  { label: 'Forecast saves / exports', value: metrics.cyclesCreated ?? 0 },
  { label: 'Cloud saves', value: metrics.cloudCyclesSaved ?? 0 },
  { label: 'Discussion saves', value: metrics.discussionsWritten ?? 0 },
  { label: 'Verification runs', value: metrics.verificationSessionsRun ?? 0 },
].filter(({ value }) => Number.isFinite(value) && value > 0);

/** Replaces the entire snapshot, so removed hazards never linger. Ties prefer cloud. */
export const mergeYearLedger = (local: RecapLedgerEntry[], cloud: RecapLedgerEntry[], year: number): ForecastLedgerEntry[] => {
  const entries = new Map<string, RecapLedgerEntry>();
  [...local, ...cloud].forEach((entry) => {
    if (!entry.date.startsWith(`${year}-`) || !Number.isFinite(Date.parse(entry.savedAt))) return;
    const key = `${entry.workspaceId}|${entry.date}`;
    const previous = entries.get(key);
    if (!previous || Date.parse(entry.savedAt) >= Date.parse(previous.savedAt)) entries.set(key, entry);
  });
  return [...entries.values()].filter((entry) => entry.forecastOnly || Object.keys(entry.days).length > 0);
};

export interface PersonalHistoryStatusInput {
  data: { forecastCount: number; gradedForecasts: number; accountTotals?: readonly AccountTotal[] };
  loading: boolean;
  failed: boolean;
}

const hasPersonalHistory = (data: PersonalHistoryStatusInput['data']): boolean =>
  data.forecastCount > 0 || data.gradedForecasts > 0 || Boolean(data.accountTotals?.some(({ value }) => value > 0));

export const personalHistoryStatus = ({ data, loading, failed }: PersonalHistoryStatusInput): 'loading' | 'ready' | 'empty' | 'error' => {
  if (loading) return 'loading';
  if (hasPersonalHistory(data)) return 'ready';
  return failed ? 'error' : 'empty';
};
