/**
 * Activity grid keyboard movement: arrows move a week or a day, Home and End go
 * to the first and last day of the window, and blank padding is never a target.
 */
import { dayIndexes, targetCellIndex } from './activityGridNavigation';

// Two weeks: the first day of the window is index 2 and the last is index 10.
const cells = [null, null, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', null, null, null];

describe('activity grid keyboard movement', () => {
  test('lists only the cells that hold a day', () => {
    expect(dayIndexes(cells)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test('left and right move a week, up and down move a day', () => {
    expect(targetCellIndex('ArrowLeft', 9, cells)).toBe(2);
    expect(targetCellIndex('ArrowUp', 9, cells)).toBe(8);
    expect(targetCellIndex('ArrowDown', 8, cells)).toBe(9);
  });

  test('Home and End go to the first and last day, not the padding', () => {
    expect(targetCellIndex('Home', 9, cells)).toBe(2);
    expect(targetCellIndex('End', 2, cells)).toBe(10);
  });

  test('a move onto blank padding or past the grid does nothing', () => {
    expect(targetCellIndex('ArrowRight', 9, cells)).toBeUndefined();
    expect(targetCellIndex('ArrowLeft', 2, cells)).toBeUndefined();
    expect(targetCellIndex('ArrowDown', 10, cells)).toBeUndefined();
    expect(targetCellIndex('Enter', 2, cells)).toBeUndefined();
  });

  test('an unreadable current cell does nothing', () => {
    expect(targetCellIndex('ArrowLeft', Number.NaN, cells)).toBeUndefined();
  });
});
