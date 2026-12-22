import { formatTimeInstant, isReversedWinterRange, parseWinterFreeTextTime } from './winterFreeTextTime';
import { legacyTimelineToStored } from './winterTimelineMapping';
import { legacyWindowsToStored } from './winterWindowMapping';

const iso = (value: string): string | null => {
  const parsed = parseWinterFreeTextTime({ value });
  return parsed ? formatTimeInstant(parsed) : null;
};

describe('Winter free-text schedule mapping', () => {
  it('parses month-day, numeric, weekday, and explicit-year times deterministically', () => {
    expect(iso('Thu Dec 17, 7:00 PM')).toBe('2026-12-17T19:00:00.000Z');
    expect(iso('Fri Dec 18, 7:00 AM')).toBe('2026-12-18T07:00:00.000Z');
    expect(iso('12/17 7:00 PM')).toBe('2026-12-17T19:00:00.000Z');
    expect(iso('Sun 7:30 AM')).toBe('2026-12-13T07:30:00.000Z');
    expect(iso('December 17, 2027 at 7:00 PM')).toBe('2027-12-17T19:00:00.000Z');
    expect(iso('Before the game')).toBeNull();
  });

  it('stores month-day windows at the exact UTC time and keeps unchanged mapped text on year rollover', () => {
    const sampleWindow = { id: 'w1', name: 'Sample', type: 'period' as const, starts: 'Thu Dec 17, 7:00 PM', ends: 'Fri Dec 18, 7:00 AM' };
    const fresh = legacyWindowsToStored({ windows: [sampleWindow], previous: [] });
    expect(fresh[0]).toMatchObject({
      startsAt: '2026-12-17T19:00:00.000Z',
      endsAt: '2026-12-18T07:00:00.000Z',
    });

    const window = { id: 'w1', name: 'Sample', kind: 'period' as const, startsAt: '2026-12-17T19:00:00Z', endsAt: '2026-12-18T07:00:00Z' };
    const numericWindow = { ...sampleWindow, starts: '12/17 7:00 PM', ends: '12/18 7:00 AM' };
    const rolled = legacyWindowsToStored({
      windows: [numericWindow],
      previous: [window],
      previousWindows: [numericWindow],
      referenceYear: 2030,
    });
    expect(rolled[0]).toMatchObject({ startsAt: window.startsAt, endsAt: window.endsAt });

    const entry = { id: 't1', windowId: null, at: '2026-12-17T16:00:00Z', title: 'Note' };
    const timelineEntry = { id: 't1', time: 'Thu 4:00 PM', title: 'Note', note: '', windowId: null };
    const timeline = legacyTimelineToStored({
      entries: [timelineEntry],
      previous: [entry],
      previousEntries: [timelineEntry],
      referenceYear: 2030,
    });
    expect(timeline[0]?.at).toBe(entry.at);
  });

  it('pins an event end to the edited start instead of keeping the old end', () => {
    const previousWindow = {
      id: 'w-event', name: 'Event', kind: 'event' as const,
      startsAt: '2026-12-17T19:00:00Z', endsAt: '2026-12-17T19:00:00Z',
    };
    const previousLabel = { id: 'w-event', name: 'Event', type: 'event' as const, starts: 'Thu Dec 17, 7:00 PM', ends: '' };
    const editedLabel = { ...previousLabel, starts: 'Thu Dec 17, 4:00 PM' };
    const mapped = legacyWindowsToStored({
      windows: [editedLabel],
      previous: [previousWindow],
      previousWindows: [previousLabel],
    });
    expect(mapped[0]).toMatchObject({
      startsAt: '2026-12-17T16:00:00.000Z',
      endsAt: '2026-12-17T16:00:00.000Z',
    });
    const mappedWithoutLabels = legacyWindowsToStored({ windows: [editedLabel], previous: [previousWindow] });
    expect(mappedWithoutLabels[0]).toMatchObject({
      startsAt: '2026-12-17T16:00:00.000Z',
      endsAt: '2026-12-17T16:00:00.000Z',
    });
  });
});

describe('isReversedWinterRange', () => {
  it('flags a weekday window whose end time is earlier than its start on the same day', () => {
    expect(isReversedWinterRange({ starts: 'Fri 1:00 PM', ends: 'Fri 7:00 AM' })).toBe(true);
  });

  it('keeps a same-day weekday window whose end is later', () => {
    expect(isReversedWinterRange({ starts: 'Fri 7:00 AM', ends: 'Fri 1:00 PM' })).toBe(false);
  });

  it('keeps a Monday to Friday window', () => {
    expect(isReversedWinterRange({ starts: 'Mon 7:00 AM', ends: 'Fri 7:00 PM' })).toBe(false);
  });

  it('keeps a Wednesday to Sunday window', () => {
    expect(isReversedWinterRange({ starts: 'Wed 7:00 AM', ends: 'Sun 7:00 AM' })).toBe(false);
  });

  it('keeps a Friday to Monday window', () => {
    expect(isReversedWinterRange({ starts: 'Fri 7:00 AM', ends: 'Mon 7:00 AM' })).toBe(false);
  });

  it('keeps a weekend or overnight wrap that ends on the next day', () => {
    expect(isReversedWinterRange({ starts: 'Sat 7:00 PM', ends: 'Sun 1:00 AM' })).toBe(false);
    expect(isReversedWinterRange({ starts: 'Sat 1:00 PM', ends: 'Fri 7:00 AM' })).toBe(false);
  });

  it('flags a dated end that falls before its start', () => {
    expect(isReversedWinterRange({ starts: 'Dec 22 7:00 AM', ends: 'Dec 17 7:00 AM' })).toBe(true);
  });

  it('keeps dated ranges that run months forward, including past the half-year point', () => {
    expect(isReversedWinterRange({ starts: 'Oct 15 7:00 AM', ends: 'Apr 20 7:00 AM' })).toBe(false);
    expect(isReversedWinterRange({ starts: 'Jan 1 7:00 AM', ends: 'Nov 1 7:00 AM' })).toBe(false);
  });

  it('keeps a dated range that ends more than sixty days before its start', () => {
    expect(isReversedWinterRange({ starts: 'Jun 1 7:00 AM', ends: 'Mar 1 7:00 AM' })).toBe(false);
  });

  it('flags a dated end up to sixty days before its start', () => {
    expect(isReversedWinterRange({ starts: 'Dec 22 7:00 AM', ends: 'Nov 22 7:00 AM' })).toBe(true);
  });

  it('keeps a dated range longer than three days', () => {
    expect(isReversedWinterRange({ starts: 'Dec 17 7:00 AM', ends: 'Dec 22 7:00 AM' })).toBe(false);
  });

  it('keeps a dated range across the year wrap', () => {
    expect(isReversedWinterRange({ starts: '12/30 7:00 PM', ends: '1/2 7:00 AM' })).toBe(false);
  });

  it('ignores leading and trailing spaces on dated text', () => {
    expect(isReversedWinterRange({ starts: '  Dec 22 7:00 AM ', ends: ' Dec 17 7:00 AM  ' })).toBe(true);
    expect(isReversedWinterRange({ starts: ' Dec 17 7:00 AM ', ends: '  Dec 22 7:00 AM ' })).toBe(false);
  });

  it('keeps a mixed range with a dated start and a weekday end', () => {
    expect(isReversedWinterRange({ starts: 'Dec 22 7:00 AM', ends: 'Mon 1:00 AM' })).toBe(false);
  });

  it('keeps a mixed range with a weekday start and a dated end', () => {
    expect(isReversedWinterRange({ starts: 'Fri 7:00 AM', ends: 'Dec 17 7:00 AM' })).toBe(false);
  });

  it('does not judge a word time such as evening', () => {
    expect(isReversedWinterRange({ starts: 'Fri 7:00 AM', ends: 'Fri evening' })).toBe(false);
  });

  it('does not judge a dated window whose end uses a word time', () => {
    expect(isReversedWinterRange({ starts: 'Dec 22 7:00 AM', ends: 'Dec 22 evening' })).toBe(false);
    expect(isReversedWinterRange({ starts: 'Dec 22 7:00 AM', ends: 'Dec 22 noon' })).toBe(false);
  });

  it('does not judge a same-weekday window whose end uses a word time', () => {
    expect(isReversedWinterRange({ starts: 'Fri 7:00 AM', ends: 'Fri evening' })).toBe(false);
    expect(isReversedWinterRange({ starts: 'Fri 1:00 PM', ends: 'Fri noon' })).toBe(false);
  });

  it('does not judge clock-only times', () => {
    expect(isReversedWinterRange({ starts: '10:00 PM', ends: '2:00 AM' })).toBe(false);
  });

  it('does not judge text that has no usable time', () => {
    expect(isReversedWinterRange({ starts: 'Sat 1:00 PM', ends: 'End TBD' })).toBe(false);
  });
});
