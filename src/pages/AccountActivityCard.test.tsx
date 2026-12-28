/**
 * Account activity grid: six months of days, weeks as columns, month labels,
 * shade by forecast count, and a spoken and visible description for each day.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { AccountActivityCard, buildActivityWeeks } from './AccountActivityCard';
import type { AccountForecastHistory } from './accountForecastHistory';

// Sunday 27 December 2026: the window runs from Sunday 28 June 2026 through today.
const TODAY = new Date(2026, 11, 27, 12);

const historyWith = (counts: Record<string, number>): AccountForecastHistory => ({
  forecasts: [],
  countsByDate: new Map(Object.entries(counts)),
  cloudOnly: [],
});

beforeEach(() => {
  jest.useFakeTimers({ now: TODAY });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('buildActivityWeeks', () => {
  test('covers six months as Sunday-first weeks that stop at today', () => {
    const weeks = buildActivityWeeks(TODAY, new Map());
    const days = weeks.flatMap((week) => week.days).filter((day) => day !== null);

    expect(weeks).toHaveLength(27);
    expect(weeks[0].days[0]?.date).toBe('2026-06-28');
    expect(days).toHaveLength(183);
    expect(days[days.length - 1]?.date).toBe('2026-12-27');
    expect(weeks[weeks.length - 1].days.slice(1).every((day) => day === null)).toBe(true);
  });

  test('labels the week holding the first of each month', () => {
    const labels = buildActivityWeeks(TODAY, new Map())
      .flatMap((week, index) => (week.monthLabel ? [`${index}:${week.monthLabel}`] : []));

    expect(labels).toContain('0:Jul');
    expect(labels).toContain('4:Aug');
    expect(labels[labels.length - 1]).toBe('22:Dec');
  });

  test('shades each day by its forecast count, capping at four or more', () => {
    const weeks = buildActivityWeeks(TODAY, new Map([['2026-12-20', 5], ['2026-12-21', 2]]));
    const day = (date: string) => weeks.flatMap((week) => week.days).find((item) => item?.date === date);

    expect(day('2026-12-20')).toMatchObject({ count: 5, level: 4, label: 'Sunday, December 20, 2026: 5 forecasts' });
    expect(day('2026-12-21')).toMatchObject({ count: 2, level: 2 });
    expect(day('2026-12-22')).toMatchObject({ count: 0, level: 0, label: 'Tuesday, December 22, 2026: no forecasts' });
  });
});

describe('AccountActivityCard', () => {
  test('shows one labelled square per day and the forecast days in the group name', () => {
    render(<AccountActivityCard history={historyWith({ '2026-12-20': 3, '2026-06-30': 1 })} includesCloud />);

    expect(screen.getAllByRole('img')).toHaveLength(183);
    expect(screen.getByRole('group', { name: 'Forecast activity for the last six months: 2 days with forecasts' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Sunday, December 20, 2026: 3 forecasts' })).toHaveAttribute('data-level', '3');
  });

  test('is one tab stop, and the arrow keys move between days', () => {
    render(<AccountActivityCard history={historyWith({})} includesCloud />);

    const cells = screen.getAllByRole('img');
    const tabStops = cells.filter((cell) => cell.tabIndex === 0);
    expect(tabStops).toHaveLength(1);
    expect(tabStops[0]).toHaveAttribute('aria-label', 'Sunday, December 27, 2026: no forecasts');

    fireEvent.keyDown(tabStops[0], { key: 'ArrowLeft' });
    expect(screen.getByRole('img', { name: 'Sunday, December 20, 2026: no forecasts' })).toHaveFocus();

    fireEvent.keyDown(screen.getByRole('img', { name: 'Sunday, December 20, 2026: no forecasts' }), { key: 'ArrowUp' });
    expect(screen.getByRole('img', { name: 'Saturday, December 19, 2026: no forecasts' })).toHaveFocus();
  });

  test('describes the focused day in visible text', () => {
    render(<AccountActivityCard history={historyWith({ '2026-12-20': 1 })} includesCloud />);

    fireEvent.focus(screen.getByRole('img', { name: 'Sunday, December 20, 2026: 1 forecast' }));
    expect(screen.getByText('Sunday, December 20, 2026: 1 forecast', { selector: 'p' })).toBeInTheDocument();

    fireEvent.blur(screen.getByRole('img', { name: 'Sunday, December 20, 2026: 1 forecast' }));
    expect(screen.getByText('Hover or focus a day to see its forecasts.')).toBeInTheDocument();
  });

  test('says which forecasts are counted, with cloud saves for premium accounts', () => {
    const { unmount } = render(<AccountActivityCard history={historyWith({})} includesCloud />);
    expect(screen.getByText(/saved here or in the cloud/)).toBeInTheDocument();
    unmount();

    render(<AccountActivityCard history={historyWith({})} includesCloud={false} />);
    expect(screen.getByText('This shows forecasts you still have saved on this device.')).toBeInTheDocument();
    expect(screen.queryByText(/in the cloud/)).not.toBeInTheDocument();
  });
});
