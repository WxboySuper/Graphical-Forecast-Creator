/**
 * Keyboard movement for the account activity grid. The grid is one flat list of
 * cells (weeks × 7, Sunday first), with null for the blank padding around the window.
 */

/** Index steps for the arrow keys: left and right move a week, up and down move a day. */
const KEY_STEPS: Record<string, number> = { ArrowRight: 7, ArrowLeft: -7, ArrowDown: 1, ArrowUp: -1 };

/** Indexes of the cells that hold a day (the window's days, not the blank padding). */
export const dayIndexes = <T>(cells: readonly (T | null)[]): number[] => (
  cells.flatMap((day, index) => (day ? [index] : []))
);

/** Index the key moves to from `current`, or undefined when it does nothing there. */
export const targetCellIndex = <T>(key: string, current: number, cells: readonly (T | null)[]): number | undefined => {
  if (!Number.isInteger(current)) return undefined;
  const days = dayIndexes(cells);
  const step = KEY_STEPS[key];
  let target: number | undefined;
  if (step !== undefined) target = current + step;
  else if (key === "Home") target = days[0];
  else if (key === "End") target = days[days.length - 1];
  return target !== undefined && cells[target] ? target : undefined;
};
