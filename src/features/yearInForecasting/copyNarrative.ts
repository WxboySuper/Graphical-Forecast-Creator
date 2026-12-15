/** Copy for the story scenes: cover, the year in numbers, monthly rhythm, the focus journey, and the shift. */
import type { FocusStop, ShiftSummary } from './derive';
import type { YearInForecastingData } from './fixtures';
import {
  MONTH_NAMES,
  formatDegrees,
  formatLat,
  formatLon,
  formatMiles,
  plural,
} from './format';
import type { CopyContext, StatCopy, Voice, YearCopy } from './copyTypes';

const coverDiscussionLede = ({ hasTrail }: { hasTrail: boolean }): string =>
  hasTrail
    ? 'Area forecast discussion for 2026. Outlooks drawn, forecast days covered, and a focus that would not sit still. Three numbers stay off the board until the next panel.'
    : 'Area forecast discussion for 2026. Outlooks drawn, forecast days covered, and the start of a record. Three numbers stay off the board until the next panel.';

const coverPlayfulLede = ({ hasTrail }: { hasTrail: boolean }): string =>
  hasTrail
    ? "One map, twelve months, and a year's worth of outlooks. Three numbers are hiding behind this map until you turn the page."
    : 'One map, a few months, and the start of a forecast record. Three numbers are hiding behind this map until you turn the page.';

const COVER_TEASES = [
  { label: 'Forecasts', value: '??' },
  { label: 'Forecast days', value: '??' },
  { label: 'Longest streak', value: '??' },
];

export const buildCoverCopy = ({ voice, data, derived }: CopyContext): YearCopy['cover'] => {
  const discussion = voice === 'discussion';
  const hasTrail = derived.stops.length >= 2 && derived.span !== null;
  return {
    eyebrow: discussion ? '.SYNOPSIS...' : 'Year in Forecasting',
    year: String(data.year),
    title: 'A year in forecasting',
    lede: discussion ? coverDiscussionLede({ hasTrail }) : coverPlayfulLede({ hasTrail }),
    teaseLabel: discussion ? 'Held back until the next panel' : 'Waiting behind the map',
    teases: COVER_TEASES,
    cta: discussion ? 'Begin' : 'Start',
    hint: 'Scroll, swipe, tap, or use the arrow keys. One move per scene.',
  };
};

const discussionStats = ({ data }: { data: YearInForecastingData }): StatCopy[] => [
  { value: data.forecastCount, label: 'Forecasts made', note: 'Outlook cycles issued' },
  { value: data.forecastDays, label: 'Forecast days', note: 'Days covered across those cycles' },
  { value: data.longestStreakDays, label: 'Longest streak', note: 'Consecutive forecast days in the longest run' },
];

const discussionVolumeCopy = ({ data }: { data: YearInForecastingData }): YearCopy['volume'] => {
  const streakUnit = data.longestStreakDays === 1 ? 'day' : 'days';
  return {
    eyebrow: '.SYNOPSIS...',
    heading: `${data.forecastCount} forecasts, ${data.forecastDays} forecast days, a ${data.longestStreakDays}-day streak.`,
    lede: `The year recorded ${plural({ count: data.forecastCount, singular: 'outlook' })} covering ${plural({ count: data.forecastDays, singular: 'forecast day' })}. The longest run of back-to-back forecast days was ${data.longestStreakDays} ${streakUnit}.`,
    stats: discussionStats({ data }),
    footnote: 'Counts only. No averages, no scores.',
    revealLabel: 'Your year in numbers',
  };
};

const playfulStreakHeadline = ({ days }: { days: number }): string =>
  days === 1 ? 'A 1-day streak.' : `A ${days}-day streak.`;

const playfulStreakNote = ({ days }: { days: number }): string =>
  days === 1 ? 'Back-to-back days: 1. Everyone starts somewhere.' : `Days in a row: ${days}. The chain held.`;

const playfulStreakLedeTail = ({ days }: { days: number }): string =>
  days === 1
    ? 'Every streak starts with day one.'
    : `The longest run without a break: ${plural({ count: days, singular: 'day' })}.`;

const playfulVolumeCopy = ({ data }: { data: YearInForecastingData }): YearCopy['volume'] => ({
  eyebrow: 'The year in three numbers',
  heading: `${data.forecastCount} forecasts. ${data.forecastDays} forecast days. ${playfulStreakHeadline({ days: data.longestStreakDays })}`,
  lede: `You sat down with the map ${data.forecastCount} times this year, and those forecasts covered ${data.forecastDays} days. ${playfulStreakLedeTail({ days: data.longestStreakDays })}`,
  stats: [
    { value: data.forecastCount, label: 'Forecasts made', note: 'Fresh maps you filled in' },
    { value: data.forecastDays, label: 'Forecast days', note: 'Days your forecasts covered' },
    { value: data.longestStreakDays, label: 'Longest streak', note: playfulStreakNote({ days: data.longestStreakDays }) },
  ],
  footnote: `Three numbers, all from your own ${data.year} record.`,
  revealLabel: 'Your year in numbers',
});

export const buildVolumeCopy = ({ voice, data }: { voice: Voice; data: YearInForecastingData }): YearCopy['volume'] =>
  voice === 'discussion' ? discussionVolumeCopy({ data }) : playfulVolumeCopy({ data });

const RHYTHM_SHARED = {
  skipGuess: 'Skip the guess',
  peakBadge: 'Busiest month',
  countsCaption: 'Forecasts per month',
};

const discussionRhythmCopy = (): YearCopy['rhythm'] => ({
  ...RHYTHM_SHARED,
  eyebrow: '.RHYTHM...',
  heading: 'Forecasts by month',
  prompt: 'Before the chart loads: which month carried the most outlooks? Tap a month to make your call.',
  promptAfter: 'Twelve months, one bar each.',
  footnote: 'Each bar counts the forecasts issued that month.',
  yourCall: 'Your call',
});

const playfulRhythmCopy = (): YearCopy['rhythm'] => ({
  ...RHYTHM_SHARED,
  eyebrow: 'Forecasts by month',
  heading: 'When did you show up?',
  prompt: 'Quick guess before the bars appear: which month did you forecast the most? Tap one.',
  promptAfter: 'Twelve bars, one for every month.',
  footnote: 'One bar per month. Taller means more forecasts.',
  yourCall: 'Your guess',
});

export const buildRhythmCopy = ({ voice }: { voice: Voice }): YearCopy['rhythm'] =>
  voice === 'discussion' ? discussionRhythmCopy() : playfulRhythmCopy();

interface JourneyStops {
  stops: ReadonlyArray<FocusStop>;
  north: FocusStop;
}

interface JourneyCaptionInput extends JourneyStops {
  latSpan: number;
}

const journeyDiscussionCaption = ({ stops, north, latSpan }: JourneyCaptionInput): string => {
  const start = stops[0];
  const end = stops[stops.length - 1];
  const northLine =
    north.month === start.month
      ? `${MONTH_NAMES[north.month]} was already the northernmost centre at ${formatLat(north)}.`
      : `The focus centre reached ${formatLat(north)} by ${MONTH_NAMES[north.month]}.`;
  return `${MONTH_NAMES[start.month]} opened near ${formatLat(start)}, ${formatLon(start)}. ${northLine} It finished near ${formatLat(end)}, ${formatLon(end)} in ${MONTH_NAMES[end.month]}, a ${formatDegrees({ value: latSpan })} latitude range.`;
};

const journeyPlayfulCaption = ({ stops, north }: JourneyStops): string => {
  const start = stops[0];
  const end = stops[stops.length - 1];
  const climb =
    north.month === start.month
      ? `${MONTH_NAMES[start.month]} was already the northernmost stop at ${formatLat(north)}`
      : `${MONTH_NAMES[start.month]} sat near ${formatLat(start)}. By ${MONTH_NAMES[north.month]} your focus had climbed to ${formatLat(north)}`;
  return `${climb}, and ${MONTH_NAMES[end.month]} brought it back to ${formatLat(end)}. Not lost. Just covering ground.`;
};

const journeyCaptionFor = ({ voice, derived }: { voice: Voice; derived: CopyContext['derived'] }): string => {
  const { stops, span } = derived;
  if (stops.length < 2 || span === null) return '';
  if (voice === 'discussion') {
    return journeyDiscussionCaption({ stops, north: span.north, latSpan: span.latSpan });
  }
  return journeyPlayfulCaption({ stops, north: span.north });
};

const JOURNEY_SHARED = {
  timelineLabel: 'Month by month',
  replay: 'Replay path',
  legend: 'Coarse monthly centre',
};

const discussionJourneyCopy = ({ caption }: { caption: string }): YearCopy['journey'] => ({
  ...JOURNEY_SHARED,
  eyebrow: '.FOCUS...',
  heading: 'Where the focus moved',
  caption,
  footnote:
    "Dots mark the coarse centre of each month's forecast areas, not forecast outlines. The camera follows the centres in calendar order.",
  done: 'Twelve centres, one loop.',
});

const playfulJourneyCopy = ({ caption }: { caption: string }): YearCopy['journey'] => ({
  ...JOURNEY_SHARED,
  eyebrow: 'Where your focus moved',
  heading: 'Your focus took the scenic route',
  caption,
  footnote:
    "Each dot is the rough centre of that month's forecast areas, not the shapes you drew. The camera is just following the dots.",
  done: 'That is the whole loop.',
});

export const buildJourneyCopy = ({ voice, derived }: { voice: Voice; derived: CopyContext['derived'] }): YearCopy['journey'] => {
  const caption = journeyCaptionFor({ voice, derived });
  return voice === 'discussion' ? discussionJourneyCopy({ caption }) : playfulJourneyCopy({ caption });
};

const emptySplitCopy = (): YearCopy['split'] => ({
  eyebrow: '',
  heading: '',
  body: '',
  footnote: '',
  layerTop: '',
  layerTopCoord: '',
  layerTopTag: '',
  layerBottom: '',
  layerBottomCoord: '',
  layerBottomTag: '',
  connector: '',
  stat: '',
});

const splitDiscussionBody = ({ shift }: { shift: ShiftSummary }): string =>
  `The top layer holds the ${MONTH_NAMES[shift.to.month]} centre near ${formatLat(shift.to)}; the bottom holds ${MONTH_NAMES[shift.from.month]} near ${formatLat(shift.from)}. Slide them apart: the gap is about ${formatMiles({ miles: shift.miles })} miles, and by ${MONTH_NAMES[shift.closingTo.month]} the centre was back within about ${formatMiles({ miles: shift.closingMiles })} miles of ${MONTH_NAMES[shift.from.month]}.`;

const splitPlayfulBody = ({ shift }: { shift: ShiftSummary }): string =>
  `Stack ${MONTH_NAMES[shift.from.month]} and ${MONTH_NAMES[shift.to.month]} on the same map and they look like one world. Pull the layers apart: ${MONTH_NAMES[shift.to.month]} was looking about ${formatMiles({ miles: shift.miles })} miles from where ${MONTH_NAMES[shift.from.month]} started. By ${MONTH_NAMES[shift.closingTo.month]} you were back within roughly ${formatMiles({ miles: shift.closingMiles })} miles.`;

const shiftLayerLabels = ({ shift }: { shift: ShiftSummary }) => ({
  layerTop: `${MONTH_NAMES[shift.to.month]} centre`,
  layerTopCoord: formatLat(shift.to),
  layerTopTag: 'Farthest move',
  layerBottom: `${MONTH_NAMES[shift.from.month]} centre`,
  layerBottomCoord: formatLat(shift.from),
  layerBottomTag: 'Start of the year',
  connector: `about ${formatMiles({ miles: shift.miles })} miles apart`,
  stat: `By ${MONTH_NAMES[shift.closingTo.month]}: back within about ${formatMiles({ miles: shift.closingMiles })} miles of ${MONTH_NAMES[shift.from.month]}`,
});

const discussionSplitCopy = ({ shift }: { shift: ShiftSummary }): YearCopy['split'] => ({
  ...shiftLayerLabels({ shift }),
  eyebrow: '.SHIFT...',
  heading: `Two layers, one ${formatMiles({ miles: shift.miles })}-mile shift`,
  body: splitDiscussionBody({ shift }),
  footnote: 'Distance is measured between the coarse monthly centres. It describes where focus moved, not where weather happened.',
});

const playfulSplitCopy = ({ shift }: { shift: ShiftSummary }): YearCopy['split'] => ({
  ...shiftLayerLabels({ shift }),
  eyebrow: 'The shift',
  heading: 'Same map. Two moments. One big gap.',
  body: splitPlayfulBody({ shift }),
  footnote: 'Measured between the coarse monthly centres, so it is a rough distance. A very rough distance with a very nice arc.',
});

export const buildSplitCopy = ({ voice, derived }: { voice: Voice; derived: CopyContext['derived'] }): YearCopy['split'] => {
  const { shift } = derived;
  if (!shift) return emptySplitCopy();
  return voice === 'discussion' ? discussionSplitCopy({ shift }) : playfulSplitCopy({ shift });
};
