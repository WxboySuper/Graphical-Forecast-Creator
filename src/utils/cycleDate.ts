/** Formats a YYYY-MM-DD cycle date in local time; `new Date(value)` would read it as UTC and show the day before. */
export const formatShortCycleDate = (cycleDate: string): string =>
  new Date(`${cycleDate.slice(0, 10)}T00:00:00`).toLocaleDateString();
