import type { SavedCycle } from '../store/forecastSlice';
import type { OutlookType } from '../types/outlooks';
import { getLocalCalendarDate } from './localDate';

export const SEASON_REPORT_HAZARDS: ReadonlyArray<{ key: OutlookType; label: string }> = [
  { key: 'tornado', label: 'Tornado' },
  { key: 'wind', label: 'Wind' },
  { key: 'hail', label: 'Hail' },
  { key: 'categorical', label: 'Categorical' },
  { key: 'totalSevere', label: 'Total severe' },
  { key: 'day4-8', label: 'Day 4–8' },
];

export interface SeasonReportSummary {
  year: number;
  throughDate: string;
  forecastCount: number;
  forecastDays: number;
  outlookCount: number;
  hazards: Array<{ key: OutlookType; label: string; count: number }>;
}

const isValidCalendarDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/** Summarizes saved severe forecasts for a calendar year, without exposing their labels or IDs. */
export const buildSeasonReport = (
  cycles: SavedCycle[],
  year: number,
  today: Date = new Date(),
): SeasonReportSummary => {
  const todayKey = getLocalCalendarDate(today);
  const yearEnd = `${year}-12-31`;
  const throughDate = todayKey < yearEnd ? todayKey : yearEnd;
  const firstDay = `${year}-01-01`;
  const yearCycles = cycles.filter((cycle) =>
    cycle && isValidCalendarDate(cycle.cycleDate) && cycle.cycleDate >= firstDay && cycle.cycleDate <= throughDate,
  );
  let forecastCount = 0;
  let forecastDays = 0;
  let outlookCount = 0;
  const hazardCounts = new Map(SEASON_REPORT_HAZARDS.map(({ key }) => [key, 0]));

  yearCycles.forEach((cycle) => {
    let cycleForecastDays = 0;
    let cycleOutlooks = 0;
    Object.values(cycle.forecastCycle?.days ?? {}).forEach((day) => {
      if (!day) return;
      const data = day.data;
      const dayHasForecast = Boolean(day.metadata?.lowProbabilityOutlooks?.length) ||
        Object.entries(data ?? {}).some(([, map]) => map instanceof Map && map.size > 0);
      if (dayHasForecast) cycleForecastDays += 1;
      Object.entries(data ?? {}).forEach(([rawKey, map]) => {
        if (!(map instanceof Map) || map.size === 0) return;
        const key = rawKey as OutlookType;
        cycleOutlooks += map.size;
        if (hazardCounts.has(key)) hazardCounts.set(key, (hazardCounts.get(key) ?? 0) + 1);
      });
    });
    if (cycleForecastDays > 0) forecastCount += 1;
    forecastDays += cycleForecastDays;
    outlookCount += cycleOutlooks;
  });

  return {
    year,
    throughDate,
    forecastCount,
    forecastDays,
    outlookCount,
    hazards: SEASON_REPORT_HAZARDS.map(({ key, label }) => ({ key, label, count: hazardCounts.get(key) ?? 0 }))
      .filter(({ count }) => count > 0),
  };
};
