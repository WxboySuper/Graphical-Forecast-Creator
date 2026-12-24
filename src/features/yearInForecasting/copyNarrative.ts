/** Copy for the story scenes: cover, the year in numbers, monthly rhythm, the focus journey, and the shift. */
import type { FocusStop, ShiftSummary } from './derive';
import { isSteadyFocus } from './derive';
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

/** Discussion-voice cover lede for a year with or without a focus trail. */
const coverDiscussionLede = ({ hasTrail, steady, year }: { hasTrail: boolean; steady: boolean; year: number }): string =>
  hasTrail
    ? `Area forecast discussion for ${year}. Outlooks drawn, forecast days covered, and ${steady ? 'a focus that held its ground' : 'a focus that would not sit still'}. Three numbers stay off the board until the next panel.`
    : `Area forecast discussion for ${year}. Outlooks drawn, forecast days covered, and the start of a record. Three numbers stay off the board until the next panel.`;

/** Playful cover lede for a year with or without a focus trail. */
const coverPlayfulLede = ({ hasTrail }: { hasTrail: boolean }): string =>
  hasTrail
    ? "One map, twelve months, and a year's worth of outlooks. Three numbers are hiding behind this map until you turn the page."
    : 'One map, a few months, and the start of a forecast record. Three numbers are hiding behind this map until you turn the page.';

const COVER_TEASES = [
  { label: 'Forecasts', value: '??' },
  { label: 'Forecast days', value: '??' },
  { label: 'Longest streak', value: '??' },
];

/** Cover copy for the selected voice. */
export const buildCoverCopy = ({ voice, data, derived }: CopyContext): YearCopy['cover'] => {
  const discussion = voice === 'discussion';
  const hasTrail = derived.stops.length >= 2 && derived.span !== null;
  return {
    eyebrow: discussion ? '.SYNOPSIS...' : 'Year in Forecasting',
    year: String(data.year),
    title: 'A year in forecasting',
    lede: discussion ? coverDiscussionLede({ hasTrail, steady: isSteadyFocus(derived.shift), year: data.year }) : coverPlayfulLede({ hasTrail }),
    teaseLabel: discussion ? 'Held back until the next panel' : 'Waiting behind the map',
    teases: COVER_TEASES,
    cta: discussion ? 'Begin' : 'Start',
    hint: 'Scroll, swipe, tap, or use the arrow keys. One move per scene.',
  };
};

/** Stat cards for the discussion-voice totals scene. */
const discussionStats = ({ data }: { data: YearInForecastingData }): StatCopy[] => [
  { value: data.forecastCount, label: 'Forecasts made', note: 'Outlook cycles issued' },
  { value: data.forecastDays, label: 'Forecast days', note: 'Days covered across those cycles' },
  { value: data.longestStreakDays, label: 'Longest streak', note: 'Consecutive forecast days in the longest run' },
];

/** Discussion-voice copy for the year in numbers. */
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

/** Short streak phrase for the playful totals headline. */
const playfulStreakHeadline = ({ days }: { days: number }): string =>
  days === 1 ? 'A 1-day streak.' : `A ${days}-day streak.`;

/** Streak note under the playful totals stat card. */
const playfulStreakNote = ({ days }: { days: number }): string =>
  days === 1 ? 'Back-to-back days: 1. Everyone starts somewhere.' : `Days in a row: ${days}. The chain held.`;

/** Closing sentence of the playful totals lede. */
const playfulStreakLedeTail = ({ days }: { days: number }): string =>
  days === 1
    ? 'Every streak starts with day one.'
    : `The longest run without a break: ${plural({ count: days, singular: 'day' })}.`;

/** Playful copy for the year in numbers. */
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

/** Totals copy for the selected voice. */
export const buildVolumeCopy = ({ voice, data }: { voice: Voice; data: YearInForecastingData }): YearCopy['volume'] =>
  voice === 'discussion' ? discussionVolumeCopy({ data }) : playfulVolumeCopy({ data });

const RHYTHM_SHARED = {
  skipGuess: 'Skip the guess',
  peakBadge: 'Busiest month',
  countsCaption: 'Forecasts per month',
};

/** Discussion-voice copy for the busiest-month scene. */
const discussionRhythmCopy = (): YearCopy['rhythm'] => ({
  ...RHYTHM_SHARED,
  eyebrow: '.RHYTHM...',
  heading: 'Forecasts by month',
  prompt: 'Before the chart loads: which month carried the most outlooks? Tap a month to make your call.',
  promptAfter: 'Twelve months, one bar each.',
  footnote: 'Each bar counts the forecasts issued that month.',
  yourCall: 'Your call',
});

/** Playful copy for the busiest-month scene. */
const playfulRhythmCopy = (): YearCopy['rhythm'] => ({
  ...RHYTHM_SHARED,
  eyebrow: 'Forecasts by month',
  heading: 'When did you show up?',
  prompt: 'Quick guess before the bars appear: which month did you forecast the most? Tap one.',
  promptAfter: 'Twelve bars, one for every month.',
  footnote: 'One bar per month. Taller means more forecasts.',
  yourCall: 'Your guess',
});

/** Busiest-month copy for the selected voice. */
export const buildRhythmCopy = ({ voice }: { voice: Voice }): YearCopy['rhythm'] =>
  voice === 'discussion' ? discussionRhythmCopy() : playfulRhythmCopy();

interface JourneyStops {
  stops: ReadonlyArray<FocusStop>;
  north: FocusStop;
}

interface JourneyCaptionInput extends JourneyStops {
  latSpan: number;
}

/** Discussion-voice caption describing the focus trail. */
const journeyDiscussionCaption = ({ stops, north, latSpan }: JourneyCaptionInput): string => {
  const start = stops[0];
  const end = stops[stops.length - 1];
  const northLine =
    north.month === start.month
      ? `${MONTH_NAMES[north.month]} was already the northernmost centre at ${formatLat(north)}.`
      : `The focus centre reached ${formatLat(north)} by ${MONTH_NAMES[north.month]}.`;
  if (north.month === end.month && north.month !== start.month) {
    return `${MONTH_NAMES[start.month]} opened near ${formatLat(start)}, ${formatLon(start)}. It finished at its northernmost, near ${formatLat(end)}, ${formatLon(end)} in ${MONTH_NAMES[end.month]}, a ${formatDegrees({ value: latSpan })} latitude range.`;
  }
  return `${MONTH_NAMES[start.month]} opened near ${formatLat(start)}, ${formatLon(start)}. ${northLine} It finished near ${formatLat(end)}, ${formatLon(end)} in ${MONTH_NAMES[end.month]}, a ${formatDegrees({ value: latSpan })} latitude range.`;
};

/** Playful caption describing the focus trail. */
const journeyPlayfulCaption = ({ stops, north }: JourneyStops): string => {
  const start = stops[0];
  const end = stops[stops.length - 1];
  const signOff = 'Not lost. Just covering ground.';
  if (north.month === start.month) {
    return `${MONTH_NAMES[start.month]} was already the northernmost stop at ${formatLat(north)}, and ${MONTH_NAMES[end.month]} finished at ${formatLat(end)}. ${signOff}`;
  }
  const climb = `${MONTH_NAMES[start.month]} sat near ${formatLat(start)}. By ${MONTH_NAMES[north.month]} your focus had climbed to ${formatLat(north)}`;
  if (north.month === end.month) return `${climb}, and that is where it finished. ${signOff}`;
  return `${climb}, and ${MONTH_NAMES[end.month]} brought it back to ${formatLat(end)}. ${signOff}`;
};

/** Picks the journey caption, or empty text when there are too few centres. */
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

/** Discussion-voice copy for the focus journey. */
const discussionJourneyCopy = ({
  caption,
  stops,
}: {
  caption: string;
  stops: ReadonlyArray<FocusStop>;
}): YearCopy['journey'] => ({
  ...JOURNEY_SHARED,
  eyebrow: '.FOCUS...',
  heading: 'Where the focus moved',
  caption,
  footnote:
    "Dots mark the coarse centre of each month's forecast areas, not forecast outlines. The camera follows the centres in calendar order.",
  done: `${plural({ count: stops.length, singular: 'centre' })}, one loop.`,
});

/** Playful copy for the focus journey. */
const playfulJourneyCopy = ({ caption }: { caption: string }): YearCopy['journey'] => ({
  ...JOURNEY_SHARED,
  eyebrow: 'Where your focus moved',
  heading: 'Your focus took the scenic route',
  caption,
  footnote:
    "Each dot is the rough centre of that month's forecast areas, not the shapes you drew. The camera is just following the dots.",
  done: 'That is the whole loop.',
});

/** Focus journey copy for the selected voice. */
export const buildJourneyCopy = ({ voice, derived }: { voice: Voice; derived: CopyContext['derived'] }): YearCopy['journey'] => {
  const caption = journeyCaptionFor({ voice, derived });
  const copy =
    voice === 'discussion'
      ? discussionJourneyCopy({ caption, stops: derived.stops })
      : playfulJourneyCopy({ caption });
  if (!isSteadyFocus(derived.shift)) return copy;
  return {
    ...copy,
    heading: 'Your focus stayed put',
    caption: `Every monthly centre stayed near ${formatLat(derived.stops[0])}. One patch of map, all year.`,
  };
};

/** Blank split copy used when there is no shift to show. */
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

/** True when the farthest centre is also the last one, so the year never came back. */
const endsFarthest = ({ shift }: { shift: ShiftSummary }): boolean => shift.closingTo.month === shift.to.month;

/** Discussion-voice body explaining the two layers and gap. */
const splitDiscussionBody = ({ shift }: { shift: ShiftSummary }): string =>
  `The top layer holds the ${MONTH_NAMES[shift.to.month]} centre near ${formatLat(shift.to)}; the bottom holds ${MONTH_NAMES[shift.from.month]} near ${formatLat(shift.from)}. Slide them apart: the gap is about ${formatMiles({ miles: shift.miles })} miles${
    endsFarthest({ shift })
      ? `. ${MONTH_NAMES[shift.to.month]} is also the latest centre on record.`
      : `, and by ${MONTH_NAMES[shift.closingTo.month]} the centre was back within about ${formatMiles({ miles: shift.closingMiles })} miles of ${MONTH_NAMES[shift.from.month]}.`
  }`;

/** Playful body explaining the two layers and gap. */
const splitPlayfulBody = ({ shift }: { shift: ShiftSummary }): string =>
  `Stack ${MONTH_NAMES[shift.from.month]} and ${MONTH_NAMES[shift.to.month]} on the same map and they look like one world. Pull the layers apart: ${MONTH_NAMES[shift.to.month]} was looking about ${formatMiles({ miles: shift.miles })} miles from where ${MONTH_NAMES[shift.from.month]} started.${
    endsFarthest({ shift })
      ? ' And that is where the trail ends.'
      : ` By ${MONTH_NAMES[shift.closingTo.month]} you were back within roughly ${formatMiles({ miles: shift.closingMiles })} miles.`
  }`;

/** Layer names, coordinates, connector, and stat derived from the shift. */
const shiftLayerLabels = ({ shift }: { shift: ShiftSummary }) => ({
  layerTop: `${MONTH_NAMES[shift.to.month]} centre`,
  layerTopCoord: formatLat(shift.to),
  layerTopTag: 'Farthest move',
  layerBottom: `${MONTH_NAMES[shift.from.month]} centre`,
  layerBottomCoord: formatLat(shift.from),
  layerBottomTag: 'Start of the year',
  connector: `about ${formatMiles({ miles: shift.miles })} miles apart`,
  stat: endsFarthest({ shift })
    ? `${MONTH_NAMES[shift.to.month]}: the latest centre, and the farthest from ${MONTH_NAMES[shift.from.month]}`
    : `By ${MONTH_NAMES[shift.closingTo.month]}: back within about ${formatMiles({ miles: shift.closingMiles })} miles of ${MONTH_NAMES[shift.from.month]}`,
});

/** Discussion-voice copy for the SHIFT split scene. */
const discussionSplitCopy = ({ shift }: { shift: ShiftSummary }): YearCopy['split'] => ({
  ...shiftLayerLabels({ shift }),
  eyebrow: '.SHIFT...',
  heading: `Two layers, one ${formatMiles({ miles: shift.miles })}-mile shift`,
  body: splitDiscussionBody({ shift }),
  footnote: 'Distance is measured between the coarse monthly centres. It describes where focus moved, not where weather happened.',
});

/** Playful copy for the SHIFT split scene. */
const playfulSplitCopy = ({ shift }: { shift: ShiftSummary }): YearCopy['split'] => ({
  ...shiftLayerLabels({ shift }),
  eyebrow: 'The shift',
  heading: 'Same map. Two moments. One big gap.',
  body: splitPlayfulBody({ shift }),
  footnote: 'Measured between the coarse monthly centres, so it is a rough distance. A very rough distance with a very nice arc.',
});

/** Split copy for a year whose focus never moved far enough to call it a shift. */
const steadySplitCopy = ({ voice, shift }: { voice: Voice; shift: ShiftSummary }): YearCopy['split'] => ({
  ...shiftLayerLabels({ shift }),
  eyebrow: voice === 'discussion' ? '.SHIFT...' : 'The shift',
  heading: 'Same map. Same spot.',
  body: `Stack ${MONTH_NAMES[shift.from.month]} and ${MONTH_NAMES[shift.to.month]} on the same map and they line up. Your monthly focus stayed in the same area all year.`,
  footnote: 'Measured between the coarse monthly centres, so small moves do not show.',
  layerTopTag: 'Same area',
  connector: 'same spot',
  stat: `By ${MONTH_NAMES[shift.closingTo.month]}: still in the same area as ${MONTH_NAMES[shift.from.month]}`,
});

/** SHIFT split copy for the selected voice. */
export const buildSplitCopy = ({ voice, derived }: { voice: Voice; derived: CopyContext['derived'] }): YearCopy['split'] => {
  const { shift } = derived;
  if (!shift) return emptySplitCopy();
  if (isSteadyFocus(shift)) return steadySplitCopy({ voice, shift });
  return voice === 'discussion' ? discussionSplitCopy({ shift }) : playfulSplitCopy({ shift });
};
