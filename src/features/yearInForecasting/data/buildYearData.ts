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
  year: number;
  forecastCount: number;
  forecastDays: number;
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
  const shares = HAZARDS.map((hazard) => {
    const exact = (counts[hazard] / total) * 100;
    return { hazard, value: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let remaining = 100 - shares.reduce((sum, share) => sum + share.value, 0);
  shares.slice().sort((a, b) => b.remainder - a.remainder || HAZARDS.indexOf(a.hazard) - HAZARDS.indexOf(b.hazard))
    .slice(0, remaining)
    .forEach(({ hazard }) => {
      const share = shares.find((item) => item.hazard === hazard);
      if (share) share.value += 1;
      remaining -= 1;
    });
  return Object.fromEntries(shares.map(({ hazard, value }) => [hazard, value])) as Record<HazardKey, number>;
};

const centerOf = (points: LedgerPoint[]): LonLat | null => points.length
  ? {
    lon: points.reduce((sum, point) => sum + point[0], 0) / points.length,
    lat: points.reduce((sum, point) => sum + point[1], 0) / points.length,
  }
  : null;

const bestProduct = (card: GradeCard): { hazard: HazardKey; score: number } | null => {
  const candidates = HAZARDS.flatMap((hazard) => {
    const score = card.productGrades[hazard];
    return typeof score === 'number' && Number.isFinite(score) ? [{ hazard, score }] : [];
  });
  return candidates.sort((a, b) => b.score - a.score || HAZARDS.indexOf(a.hazard) - HAZARDS.indexOf(b.hazard))[0] ?? null;
};

/** Builds a report from retained local ledger entries and grade cards for one calendar year. */
export const buildYearData = (
  ledger: ForecastLedgerEntry[],
  gradeCards: GradeCard[],
  year: number,
): YearInForecastingData => {
  const entries = ledger.flatMap((entry) => {
    const parts = localDateParts(entry.date);
    return parts?.year === year ? [{ entry, parts }] : [];
  });
  const monthEntries = Array.from({ length: 12 }, (_, month) => entries.filter(({ parts }) => parts.month === month));
  const forecastDates = new Set(entries.map(({ entry }) => entry.date));
  const orderedDates = Array.from(forecastDates).sort();
  let streak = 0;
  let longestStreakDays = 0;
  let previous: Date | null = null;
  orderedDates.forEach((date) => {
    const current = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))));
    streak = previous && current.getTime() - previous.getTime() === 86_400_000 ? streak + 1 : 1;
    longestStreakDays = Math.max(longestStreakDays, streak);
    previous = current;
  });

  const hazardCounts: Record<HazardKey, number> = { hail: 0, wind: 0, tornado: 0 };
  let forecastDays = 0;
  entries.forEach(({ entry }) => {
    const days = Object.values(entry.days);
    forecastDays += days.length;
    days.forEach((day) => HAZARDS.forEach((hazard) => {
      if (day?.hazards?.[hazard]) hazardCounts[hazard] += 1;
    }));
  });
  const hazardTotal = Object.values(hazardCounts).reduce((sum, count) => sum + count, 0);
  const hazardMix = hazardTotal === 0 ? null : wholePercentages(hazardCounts, hazardTotal);

  const graded = gradeCards.flatMap((card) => {
    const date = localCardDate(card);
    const parts = date ? localDateParts(date) : null;
    return parts?.year === year && card.grade !== null && card.letter
      ? [{ card, date: date as string, parts, product: bestProduct(card) }]
      : [];
  });
  const best = graded
    .filter((item): item is typeof item & { product: NonNullable<typeof item.product> } => item.product !== null)
    .sort((a, b) => (b.card.grade as number) - (a.card.grade as number) || a.date.localeCompare(b.date))[0];

  return {
    year,
    forecastCount: entries.length,
    forecastDays,
    longestStreakDays,
    hazardMix,
    gradedForecasts: graded.length,
    bestGradedDay: best ? {
      month: best.parts.month,
      day: best.parts.day,
      grade: best.card.letter as string,
      hazard: best.product.hazard,
    } : null,
    months: monthEntries.map((month, index) => ({
      month: index,
      forecasts: month.length,
      focusCentre: centerOf(month.flatMap(({ entry }) => Object.values(entry.days).flatMap((day) =>
        HAZARDS.flatMap((hazard) => {
          const point = day?.hazards?.[hazard];
          return point ? [point] : [];
        }),
      ))),
    })),
  };
};
