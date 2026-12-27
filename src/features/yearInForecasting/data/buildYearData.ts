import type { GradeCard } from '../../../types/forecastGrade';
import type { ForecastLedgerEntry, LedgerPoint } from '../../../utils/forecastLedger';
import { getLocalCalendarDate } from '../../../utils/localDate';

export type HazardKey = 'hail' | 'wind' | 'tornado';

export interface LonLat {
  lat: number;
  lon: number;
}

export interface MonthlyFocus {
  /** Zero-based month index, where 0 is January. */
  month: number;
  forecasts: number;
  /** Mean of the recorded coarse hazard centres, or null when none were recorded. */
  focusCentre: LonLat | null;
}

export interface BestGradedDay {
  /** Zero-based month index. */
  month: number;
  day: number;
  grade: string;
  hazard: HazardKey;
}

export interface YearInForecastingData {
  forecastDates?: Array<{ date: string; count: number }>;
  hazardCentres?: Array<{ date: string; hazard: string; lon: number; lat: number }>;
  grades?: Array<{ date: string; letter: string; score: number }>;
  accountTotals?: import('./personalHistory').AccountTotal[];
  sourceNotes?: string[];
  year: number;
  /** Saved forecasts for the year, one per workspace and forecast date. */
  forecastCount: number;
  /** Forecast days covered: each outlook day a saved forecast covers counts once, so it can exceed `forecastCount`. */
  forecastDays: number;
  /** Outlook day numbers (1 to 8) that at least one saved forecast covers. */
  coveredOutlookDays?: number[];
  longestStreakDays: number;
  /** Percent of recorded severe hazard-day work by hazard. Null when none exists. */
  hazardMix: Record<HazardKey, number> | null;
  gradedForecasts: number;
  bestGradedDay: BestGradedDay | null;
  months: MonthlyFocus[];
}

/**
 * April through July covers the April through June tornado peak and hail/wind season into July.
 * GFC history also only became reliable in April.
 */
export const CONVECTIVE_SEASON_MONTHS = [3, 4, 5, 6] as const;

const HAZARDS: readonly HazardKey[] = ['hail', 'wind', 'tornado'];
type DatedEntry = { entry: ForecastLedgerEntry; parts: { year: number; month: number; day: number } };

const localDateParts = (value: string): { year: number; month: number; day: number } | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? { year, month: month - 1, day }
    : null;
};

const localCardDate = (card: GradeCard): string | null => {
  if (card.reportDate && localDateParts(card.reportDate)) return card.reportDate;
  const timestamp = Date.parse(card.createdAt);
  return Number.isFinite(timestamp) ? getLocalCalendarDate(new Date(timestamp)) : null;
};

const wholePercentages = (counts: Record<HazardKey, number>, total: number): Record<HazardKey, number> => {
  // Hazards with the same count move together, so equal counts never show different shares.
  const groups = Array.from(new Set(HAZARDS.map((hazard) => counts[hazard]))).map((count) => {
    const exact = (count / total) * 100;
    return {
      hazards: HAZARDS.filter((hazard) => counts[hazard] === count),
      count,
      value: Math.floor(exact),
      remainder: exact - Math.floor(exact),
    };
  });
  let remaining = 100 - groups.reduce((sum, group) => sum + group.value * group.hazards.length, 0);
  // A group too large for what is left stays down, and no smaller count may pass it. The total can then read 99.
  let ceiling = Number.POSITIVE_INFINITY;
  [...groups]
    .sort((a, b) => b.remainder - a.remainder || b.count - a.count)
    .forEach((group) => {
      if (group.hazards.length <= remaining && group.value + 1 <= ceiling) {
        remaining -= group.hazards.length;
        group.value += 1;
      } else if (group.remainder > 0) {
        ceiling = Math.min(ceiling, group.value);
      }
    });
  return Object.fromEntries(
    groups.flatMap((group) => group.hazards.map((hazard) => [hazard, group.value])),
  ) as Record<HazardKey, number>;
};

const centerOf = (points: LedgerPoint[]): LonLat | null => points.length
  ? {
    lon: points.reduce((sum, point) => sum + point[0], 0) / points.length,
    lat: points.reduce((sum, point) => sum + point[1], 0) / points.length,
  }
  : null;

const bestProduct = (card: GradeCard): { hazard: HazardKey; score: number } | null => {
  const candidates = HAZARDS.flatMap((hazard) => {
    const score = card.productGrades?.[hazard];
    return typeof score === 'number' && Number.isFinite(score) ? [{ hazard, score }] : [];
  });
  return candidates.sort((a, b) => b.score - a.score || HAZARDS.indexOf(a.hazard) - HAZARDS.indexOf(b.hazard))[0] ?? null;
};

const entriesForYear = (ledger: ForecastLedgerEntry[], year: number): DatedEntry[] => ledger.flatMap((entry) => {
  const parts = localDateParts(entry.date);
  return parts?.year === year ? [{ entry, parts }] : [];
});

const longestStreak = (entries: DatedEntry[]): number => {
  const dates = Array.from(new Set(entries.map(({ entry }) => entry.date))).sort();
  let currentStreak = 0;
  let maximum = 0;
  let previous: number | null = null;
  dates.forEach((date) => {
    const current = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
    currentStreak = previous !== null && current - previous === 86_400_000 ? currentStreak + 1 : 1;
    maximum = Math.max(maximum, currentStreak);
    previous = current;
  });
  return maximum;
};

const hazardSummary = (entries: DatedEntry[]): { forecastDays: number; hazardMix: Record<HazardKey, number> | null } => {
  const counts: Record<HazardKey, number> = { hail: 0, wind: 0, tornado: 0 };
  let forecastDays = 0;
  entries.forEach(({ entry }) => {
    const days = Object.values(entry.days);
    forecastDays += days.length;
    days.forEach((day) => HAZARDS.forEach((hazard) => {
      if (Object.prototype.hasOwnProperty.call(day?.hazards ?? {}, hazard)) counts[hazard] += 1;
    }));
  });
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  return { forecastDays, hazardMix: total ? wholePercentages(counts, total) : null };
};

const focusCentre = (entries: DatedEntry[]): LonLat | null => {
  const points = entries.flatMap(({ entry }) => Object.values(entry.days).flatMap((day) =>
    HAZARDS.flatMap((hazard) => {
      const point = day?.hazards?.[hazard];
      return point ? [point] : [];
    }),
  ));
  return centerOf(points);
};

const buildMonths = (entries: DatedEntry[]): MonthlyFocus[] => Array.from({ length: 12 }, (_, month) => {
  const monthEntries = entries.filter(({ parts }) => parts.month === month);
  return {
    month,
    forecasts: monthEntries.length,
    focusCentre: focusCentre(monthEntries),
  };
});

const gradedCardsForYear = (cards: GradeCard[], year: number) => cards.flatMap((card) => {
  const date = localCardDate(card);
  const parts = date ? localDateParts(date) : null;
  return parts?.year === year && card.grade !== null && card.letter
    ? [{ card, date: date as string, parts, product: bestProduct(card) }]
    : [];
});

const bestGradedDay = (cards: GradeCard[], year: number): BestGradedDay | null => {
  const best = gradedCardsForYear(cards, year)
    .filter((item): item is typeof item & { product: NonNullable<typeof item.product> } => item.product !== null)
    .sort((a, b) => (b.card.grade as number) - (a.card.grade as number) || a.date.localeCompare(b.date))[0];
  return best ? {
    month: best.parts.month,
    day: best.parts.day,
    grade: best.card.letter as string,
    hazard: best.product.hazard,
  } : null;
};

/** Builds a report from retained local ledger entries and grade cards for one calendar year. */
export const buildYearData = (
  ledger: ForecastLedgerEntry[],
  gradeCards: GradeCard[],
  year: number,
): YearInForecastingData => {
  const entries = entriesForYear(ledger, year);
  const { forecastDays, hazardMix } = hazardSummary(entries);
  const gradedForecasts = gradedCardsForYear(gradeCards, year).length;

  return {
    year,
    forecastDates: [...new Set(entries.map(({ entry }) => entry.date))].sort().map((date) => ({
      date, count: entries.filter(({ entry }) => entry.date === date).length,
    })),
    hazardCentres: entries.flatMap(({ entry }) => Object.values(entry.days).flatMap((day) =>
      Object.entries(day?.hazards ?? {}).flatMap(([hazard, point]) => point && point.every(Number.isFinite)
        ? [{ date: entry.date, hazard, lon: point[0], lat: point[1] }] : []),
    )).sort((a, b) => a.date.localeCompare(b.date)),
    grades: gradedCardsForYear(gradeCards, year).map(({ card, date }) => ({ date, letter: card.letter as string, score: card.grade as number }))
      .filter(({ score }) => Number.isFinite(score)).sort((a, b) => a.date.localeCompare(b.date)),
    forecastCount: entries.length,
    forecastDays,
    coveredOutlookDays: [...new Set(entries.flatMap(({ entry }) => Object.keys(entry.days).map(Number)))].sort((a, b) => a - b),
    longestStreakDays: longestStreak(entries),
    hazardMix,
    gradedForecasts,
    bestGradedDay: bestGradedDay(gradeCards, year),
    months: buildMonths(entries),
  };
};
