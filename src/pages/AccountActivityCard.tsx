/**
 * Six-month activity grid on the account page: one square per local calendar
 * day, weeks as columns (Sunday first), darker for more forecasts that day.
 * Counts come from accountForecastHistory, so a forecast saved both ways is one.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../components/ui/card";
import { trackEvent } from "../lib/telemetry";
import { getLocalCalendarDate } from "../utils/localDate";
import type { AccountForecastHistory } from "./accountForecastHistory";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DEFAULT_READOUT = "Hover or focus a day to see its forecasts.";
/** Counts at or above this share the darkest shade. */
const TOP_LEVEL = 4;

export interface ActivityDay {
  /** Local calendar date, yyyy-mm-dd. */
  date: string;
  count: number;
  /** Spoken and hover text, e.g. "Friday, March 6, 2026: 2 forecasts". */
  label: string;
  /** Shade level: 0 for none, 1 to 4 for more forecasts (4 means four or more). */
  level: number;
}

export interface ActivityWeek {
  /** Sunday to Saturday. Null marks days outside the window or after today. */
  days: (ActivityDay | null)[];
  /** Short month name where this week holds the first of a month. */
  monthLabel: string | null;
}

const shiftDays = (date: Date, days: number): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

const describeDay = (day: Date, count: number): string => {
  const longDate = day.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const countText = count === 1 ? "1 forecast" : `${count} forecasts`;
  return `${longDate}: ${count === 0 ? "no forecasts" : countText}`;
};

/**
 * Lays out the six months ending today. The first column starts on the Sunday
 * on or before the window start, and the last column stops at today.
 */
export const buildActivityWeeks = (today: Date, countsByDate: ReadonlyMap<string, number>): ActivityWeek[] => {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const start = new Date(end.getFullYear(), end.getMonth() - 6, end.getDate() + 1);
  const startKey = getLocalCalendarDate(start);
  const endKey = getLocalCalendarDate(end);
  const first = shiftDays(start, -start.getDay());
  const weeks: ActivityWeek[] = [];

  for (let weekIndex = 0; shiftDays(first, weekIndex * 7) <= end; weekIndex += 1) {
    const days: (ActivityDay | null)[] = Array.from({ length: 7 }, (_, dayOfWeek) => {
      const day = shiftDays(first, weekIndex * 7 + dayOfWeek);
      const date = getLocalCalendarDate(day);
      if (date < startKey || date > endKey) return null;
      const count = countsByDate.get(date) ?? 0;
      return { date, count, label: describeDay(day, count), level: Math.min(count, TOP_LEVEL) };
    });
    const firstOfMonth = days.find((day) => day !== null && day.date.endsWith("-01")) ?? null;
    const monthLabel = firstOfMonth ? MONTH_NAMES[Number(firstOfMonth.date.slice(5, 7)) - 1] : null;
    weeks.push({ days, monthLabel });
  }
  return weeks;
};

const LEGEND_LEVELS = [0, 1, 2, 3, 4];

/**
 * Index steps for the arrow keys over the flat list of cells (weeks × 7, Sunday
 * first): left and right move a week, up and down move a day.
 */
const KEY_STEPS: Record<string, number> = { ArrowRight: 7, ArrowLeft: -7, ArrowDown: 1, ArrowUp: -1 };

/** Activity grid card; the note under it says which forecasts are counted. */
export const AccountActivityCard: React.FC<{ history: AccountForecastHistory; includesCloud: boolean }> = ({ history, includesCloud }) => {
  const weeks = useMemo(() => buildActivityWeeks(new Date(), history.countsByDate), [history.countsByDate]);
  const cells = useMemo(() => weeks.flatMap((week) => week.days), [weeks]);
  const firstDayIndex = cells.findIndex((day) => day !== null);
  const lastDayIndex = cells.length - 1 - [...cells].reverse().findIndex((day) => day !== null);
  // One tab stop for the whole grid, on the most recent day until the user moves it.
  const [tabStopIndex, setTabStopIndex] = useState<number | null>(null);
  const stopIndex = tabStopIndex ?? lastDayIndex;
  const gridRef = useRef<HTMLDivElement>(null);
  const [readout, setReadout] = useState(DEFAULT_READOUT);
  useEffect(() => {
    trackEvent("account_activity_viewed");
  }, []);
  const columns = { gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` };
  const activeDays = weeks.reduce((total, week) => total + week.days.filter((day) => day?.count).length, 0);

  const focusCell = (index: number) => {
    setTabStopIndex(index);
    gridRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus();
  };

  const onGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const current = Number((event.target as HTMLElement).getAttribute("data-index"));
    if (!Number.isInteger(current)) return;
    const step = KEY_STEPS[event.key];
    let target: number | undefined;
    if (step !== undefined) target = current + step;
    else if (event.key === "Home") target = firstDayIndex;
    else if (event.key === "End") target = lastDayIndex;
    if (target === undefined || target < 0 || target >= cells.length || !cells[target]) return;
    event.preventDefault();
    focusCell(target);
  };

  return (
    <Card className="account-surface-card">
      <CardHeader className="account-section-header">
        <CardTitle className="text-xl">Forecast activity</CardTitle>
        <CardDescription>The last six months, one square per day.</CardDescription>
      </CardHeader>
      <CardContent className="account-section-content account-activity">
        <div className="account-activity__scroll">
          <div className="account-activity__months" style={columns} aria-hidden="true">
            {weeks.map((week, index) => (week.monthLabel ? (
              <span key={index} style={{ gridColumnStart: index + 1 }}>{week.monthLabel}</span>
            ) : null))}
          </div>
          <div
            ref={gridRef}
            className="account-activity__grid"
            style={columns}
            role="group"
            aria-label={`Forecast activity for the last six months: ${activeDays} days with forecasts`}
            onKeyDown={onGridKeyDown}
          >
            {cells.map((day, index) => (day ? (
              <span
                key={day.date}
                role="img"
                data-index={index}
                tabIndex={index === stopIndex ? 0 : -1}
                className="account-activity__cell"
                data-level={day.level}
                title={day.label}
                aria-label={day.label}
                onMouseEnter={() => setReadout(day.label)}
                onMouseLeave={() => setReadout(DEFAULT_READOUT)}
                onFocus={() => {
                  setTabStopIndex(index);
                  setReadout(day.label);
                }}
                onBlur={() => setReadout(DEFAULT_READOUT)}
              />
            ) : (
              <span key={`blank-${index}`} className="account-activity__cell account-activity__cell--blank" aria-hidden="true" />
            )))}
          </div>
        </div>
        <p className="account-activity__readout" aria-hidden="true">{readout}</p>
        <div className="account-activity__legend" aria-hidden="true">
          <span>Fewer</span>
          {LEGEND_LEVELS.map((level) => <i key={level} className="account-activity__cell" data-level={level} />)}
          <span>More</span>
        </div>
        <p className="account-support-copy">
          {includesCloud
            ? "This shows forecasts you still have saved here or in the cloud. Forecasts you deleted do not appear."
            : "This shows forecasts you still have saved on this device."}
        </p>
      </CardContent>
    </Card>
  );
};
