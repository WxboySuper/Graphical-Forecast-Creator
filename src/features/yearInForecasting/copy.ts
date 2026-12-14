/**
 * Two voices for the same year.
 *
 * `discussion` writes the recap like a meteorologist's forecast discussion (`.SECTION...`
 * headers, measured sentences). `playful` is the friendly version with a little humour.
 * Every number in every string comes from the fixture or a pure derivation, so the two
 * voices always agree on the facts.
 */
import type { FocusStop, HazardSlice, PeakMonthSummary } from './derive';
import type { YearInForecastingData } from './fixtures';
import {
  capitalize,
  daysLabel,
  formatDegrees,
  formatLat,
  formatLon,
  formatMiles,
  joinWithAnd,
  monthName,
  monthShort,
  plural,
} from './format';
import type { DerivedYear } from './model';
import type { SceneId } from './scenes';

export type Voice = 'playful' | 'discussion';

export const DEFAULT_VOICE: Voice = 'playful';

export const resolveVoice = (value: string | null | undefined): Voice =>
  value === 'discussion' ? 'discussion' : 'playful';

export type CardFormat = 'story' | 'post';

export interface StatCopy {
  value: number;
  label: string;
  note: string;
}

export interface YearCopy {
  sceneTitles: Record<SceneId, string>;
  chrome: {
    brand: string;
    year: string;
    skipToCard: string;
    review: string;
    voiceLabel: string;
    voiceNames: Record<Voice, string>;
    prev: string;
    next: string;
    end: string;
    replay: string;
    navHint: string;
  };
  cover: {
    eyebrow: string;
    year: string;
    title: string;
    lede: string;
    teaseLabel: string;
    teases: Array<{ label: string; value: string }>;
    cta: string;
    hint: string;
  };
  volume: {
    eyebrow: string;
    heading: string;
    lede: string;
    stats: StatCopy[];
    footnote: string;
    revealLabel: string;
  };
  rhythm: {
    eyebrow: string;
    heading: string;
    prompt: string;
    promptAfter: string;
    skipGuess: string;
    footnote: string;
    yourCall: string;
    peakBadge: string;
    countsCaption: string;
  };
  journey: {
    eyebrow: string;
    heading: string;
    caption: string;
    footnote: string;
    timelineLabel: string;
    replay: string;
    legend: string;
    done: string;
  };
  split: {
    eyebrow: string;
    heading: string;
    body: string;
    footnote: string;
    layerTop: string;
    layerTopCoord: string;
    layerTopTag: string;
    layerBottom: string;
    layerBottomCoord: string;
    layerBottomTag: string;
    connector: string;
    stat: string;
  };
  hazards: {
    eyebrow: string;
    heading: string;
    prompt: string;
    promptAfter: string;
    footnote: string;
    options: Array<{ key: 'hail' | 'wind' | 'tornado'; label: string }>;
    mixLabel: string;
  };
  graded: {
    eyebrow: string;
    heading: string;
    lede: string;
    note: string;
    dateLabel: string;
    gradeLabel: string;
    hazardLabel: string;
    bestBadge: string;
  };
  convective: {
    eyebrow: string;
    badge: string;
    windowLabel: string;
    heading: string;
    body: string;
    footnote: string;
    totalLabel: string;
    monthsLabel: string;
  };
  title: {
    eyebrow: string;
    kicker: string;
    basisPrefix: string;
    note: string;
    rulesHeading: string;
    rulesIntro: string;
    inputsLabel: string;
    inputLabels: {
      forecasts: string;
      activeMonths: string;
      focusSpan: string;
      busiest: string;
    };
  };
  card: {
    eyebrow: string;
    heading: string;
    body: string;
    formats: Record<CardFormat, { label: string; dims: string }>;
    download: (format: CardFormat) => string;
    replay: string;
    footnote: string;
    previewAlt: string;
  };
}

const percentWord = (voice: Voice, share: number): string =>
  voice === 'discussion' ? `${share} percent` : `${share}%`;

/** Caption for the focus journey. Needs at least the first, northernmost and last stops. */
const buildJourneyCaption = (
  voice: Voice,
  stops: ReadonlyArray<FocusStop>,
  north: FocusStop,
  span: { latSpan: number; lonSpan: number },
): string => {
  const start = stops[0];
  const end = stops[stops.length - 1];
  if (voice === 'discussion') {
    const opening = `${monthName(start.month)} opened near ${formatLat(start.lat)}, ${formatLon(start.lon)}.`;
    const northSentence =
      north.month === start.month
        ? ` ${monthName(north.month)} was already the northernmost centre at ${formatLat(north.lat)}.`
        : ` The focus centre reached ${formatLat(north.lat)} by ${monthName(north.month)}.`;
    return `${opening}${northSentence} It finished near ${formatLat(end.lat)}, ${formatLon(end.lon)} in ${monthName(end.month)}, a ${formatDegrees(span.latSpan)} latitude range.`;
  }
  const climb =
    north.month === start.month
      ? `${monthName(start.month)} was already the northernmost stop at ${formatLat(north.lat)}`
      : `${monthName(start.month)} sat near ${formatLat(start.lat)}. By ${monthName(north.month)} your focus had climbed to ${formatLat(north.lat)}`;
  return `${climb}, and ${monthName(end.month)} brought it back to ${formatLat(end.lat)}. Not lost. Just covering ground.`;
};

const buildVolumeCopy = (
  voice: Voice,
  data: YearInForecastingData,
): YearCopy['volume'] => {
  if (voice === 'discussion') {
    return {
      eyebrow: '.SYNOPSIS...',
      heading: `${data.forecastCount} forecasts, ${data.forecastDays} forecast days, a ${data.longestStreakDays}-day streak.`,
      lede: `The year recorded ${plural(data.forecastCount, 'outlook')} covering ${plural(data.forecastDays, 'forecast day')}. The longest run of back-to-back forecast days was ${data.longestStreakDays} ${data.longestStreakDays === 1 ? 'day' : 'days'}.`,
      stats: [
        { value: data.forecastCount, label: 'Forecasts made', note: 'Outlook cycles issued' },
        { value: data.forecastDays, label: 'Forecast days', note: 'Days covered across those cycles' },
        {
          value: data.longestStreakDays,
          label: 'Longest streak',
          note: 'Consecutive forecast days in the longest run',
        },
      ],
      footnote: 'Counts only. No averages, no scores.',
      revealLabel: 'Your year in numbers',
    };
  }
  const streakLine =
    data.longestStreakDays === 1
      ? 'Back-to-back days: 1. Everyone starts somewhere.'
      : `Days in a row: ${data.longestStreakDays}. The chain held.`;
  const ledeTail =
    data.longestStreakDays === 1
      ? 'Every streak starts with day one.'
      : `The longest run without a break: ${daysLabel(data.longestStreakDays)}.`;
  return {
    eyebrow: 'The year in three numbers',
    heading: `${data.forecastCount} forecasts. ${data.forecastDays} forecast days. ${
      data.longestStreakDays === 1 ? 'A 1-day streak.' : `A ${data.longestStreakDays}-day streak.`
    }`,
    lede: `You sat down with the map ${data.forecastCount} times this year, and those forecasts covered ${data.forecastDays} days. ${ledeTail}`,
    stats: [
      { value: data.forecastCount, label: 'Forecasts made', note: 'Fresh maps you filled in' },
      { value: data.forecastDays, label: 'Forecast days', note: 'Days your forecasts covered' },
      { value: data.longestStreakDays, label: 'Longest streak', note: streakLine },
    ],
    footnote: `Three numbers, all from your own ${data.year} record.`,
    revealLabel: 'Your year in numbers',
  };
};

/** Feedback line after the busiest-month guess is locked in. */
export const buildRhythmFeedback = (
  voice: Voice,
  peak: PeakMonthSummary,
  guessedMonth: number | null,
): string => {
  const { peak: busiest, runnerUp } = peak;
  const correct = guessedMonth !== null && guessedMonth === busiest.month;
  if (voice === 'discussion') {
    const base = `${monthName(busiest.month)} led the year with ${plural(busiest.count, 'outlook')}${
      runnerUp ? `, ahead of ${monthName(runnerUp.month)} with ${runnerUp.count}` : ''
    }.`;
    if (guessedMonth === null) {
      return peak.quietMonths > 0
        ? `${base} ${peak.quietMonths} months had no forecasts.`
        : base;
    }
    const call = correct ? 'Your call was right.' : `Your call was ${monthName(guessedMonth)}.`;
    return `${base} ${call}`;
  }
  const prefix = guessedMonth === null ? '' : correct ? 'Called it. ' : 'Good try. ';
  const base = `${monthName(busiest.month)} took it with ${plural(busiest.count, 'forecast')}${
    runnerUp ? `, with ${monthName(runnerUp.month)} next on ${runnerUp.count}` : ''
  }.`;
  if (peak.quietMonths >= 3) {
    return `${prefix}${base} The other ${plural(peak.quietMonths, 'month')} stayed empty.`;
  }
  return `${prefix}${base}`;
};

/** Feedback line after the top-hazard guess is locked in. */
export const buildHazardFeedback = (
  voice: Voice,
  slices: ReadonlyArray<HazardSlice>,
  guessed: string | null,
): string => {
  const top = slices[0];
  const rest = slices.slice(1);
  const guessSlice = slices.find((slice) => slice.key === guessed) ?? null;
  const correct = guessSlice !== null && guessSlice.key === top.key;
  if (voice === 'discussion') {
    const base = `${capitalize(top.key)} led the mix at ${percentWord(voice, top.share)}${
      rest.length > 0
        ? `, ahead of ${rest
            .map((slice) => `${slice.key} at ${percentWord(voice, slice.share)}`)
            .join(' and ')}`
        : ''
    }.`;
    if (guessSlice === null) return base;
    return `${base} ${correct ? 'Your call was right.' : `Your call was ${guessSlice.key}.`}`;
  }
  if (guessSlice === null) {
    return `${capitalize(top.key)} led your hazard mix with ${top.share}%.`;
  }
  if (correct) {
    return `Called it. ${capitalize(top.key)} led your hazard mix with ${top.share}%.`;
  }
  return `Good guess. ${capitalize(guessSlice.key)} showed up at ${guessSlice.share}%, but ${top.key} led the pack with ${top.share}%.`;
};

/** One-line summary of the place-name-free card blurb. */
export const describeYearOnCard = (data: YearInForecastingData, derived: DerivedYear): string => {
  if (derived.shift) {
    return `Focus moved about ${formatMiles(derived.shift.miles)} miles between the ${monthName(derived.shift.from.month)} and ${monthName(derived.shift.to.month)} centres, then came back within ${formatMiles(derived.shift.closingMiles)} miles.`;
  }
  return `${plural(data.forecastCount, 'forecast')} across ${plural(derived.activeMonths, 'month')}. A record just getting started.`;
};

/** Builds the full copy deck for one voice and one data set. */
export const buildCopy = (
  voice: Voice,
  data: YearInForecastingData,
  derived: DerivedYear,
): YearCopy => {
  const discussion = voice === 'discussion';
  const { stops, span, shift, convective, type } = derived;
  const hasTrail = stops.length >= 2 && span !== null;

  const coverLede = hasTrail
    ? discussion
      ? 'Area forecast discussion for 2026. Outlooks drawn, forecast days covered, and a focus that would not sit still. Three numbers stay off the board until the next panel.'
      : "One map, twelve months, and a year's worth of outlooks. Three numbers are hiding behind this map until you turn the page."
    : discussion
      ? 'Area forecast discussion for 2026. Outlooks drawn, forecast days covered, and the start of a record. Three numbers stay off the board until the next panel.'
      : 'One map, a few months, and the start of a forecast record. Three numbers are hiding behind this map until you turn the page.';

  const rhythm: YearCopy['rhythm'] = {
    eyebrow: discussion ? '.RHYTHM...' : 'Forecasts by month',
    heading: discussion ? 'Forecasts by month' : 'When did you show up?',
    prompt: discussion
      ? 'Before the chart loads: which month carried the most outlooks? Tap a month to make your call.'
      : 'Quick guess before the bars appear: which month did you forecast the most? Tap one.',
    promptAfter: discussion ? 'Twelve months, one bar each.' : 'Twelve bars, one for every month.',
    skipGuess: 'Skip the guess',
    footnote: discussion
      ? 'Each bar counts the forecasts issued that month.'
      : 'One bar per month. Taller means more forecasts.',
    yourCall: discussion ? 'Your call' : 'Your guess',
    peakBadge: 'Busiest month',
    countsCaption: 'Forecasts per month',
  };

  const journey: YearCopy['journey'] = {
    eyebrow: discussion ? '.FOCUS...' : 'Where your focus moved',
    heading: discussion ? 'Where the focus moved' : 'Your focus took the scenic route',
    caption: hasTrail
      ? buildJourneyCaption(voice, stops, span.north, span)
      : '',
    footnote: discussion
      ? "Dots mark the coarse centre of each month's forecast areas, not forecast outlines. The camera follows the centres in calendar order."
      : "Each dot is the rough centre of that month's forecast areas, not the shapes you drew. The camera is just following the dots.",
    timelineLabel: 'Month by month',
    replay: 'Replay path',
    legend: 'Coarse monthly centre',
    done: discussion ? 'Twelve centres, one loop.' : 'That is the whole loop.',
  };

  const splitCopy: YearCopy['split'] = shift
    ? {
        eyebrow: discussion ? '.SHIFT...' : 'The shift',
        heading: discussion
          ? `Two layers, one ${formatMiles(shift.miles)}-mile shift`
          : 'Same map. Two moments. One big gap.',
        body: discussion
          ? `The top layer holds the ${monthName(shift.to.month)} centre near ${formatLat(shift.to.lat)}; the bottom holds ${monthName(shift.from.month)} near ${formatLat(shift.from.lat)}. Slide them apart: the gap is about ${formatMiles(shift.miles)} miles, and by ${monthName(shift.closingTo.month)} the centre was back within about ${formatMiles(shift.closingMiles)} miles of ${monthName(shift.from.month)}.`
          : `Stack ${monthName(shift.from.month)} and ${monthName(shift.to.month)} on the same map and they look like one world. Pull the layers apart: ${monthName(shift.to.month)} was looking about ${formatMiles(shift.miles)} miles from where ${monthName(shift.from.month)} started. By ${monthName(shift.closingTo.month)} you were back within roughly ${formatMiles(shift.closingMiles)} miles.`,
        footnote: discussion
          ? 'Distance is measured between the coarse monthly centres. It describes where focus moved, not where weather happened.'
          : 'Measured between the coarse monthly centres, so it is a rough distance. A very rough distance with a very nice arc.',
        layerTop: `${monthName(shift.to.month)} centre`,
        layerTopCoord: formatLat(shift.to.lat),
        layerTopTag: 'Farthest move',
        layerBottom: `${monthName(shift.from.month)} centre`,
        layerBottomCoord: formatLat(shift.from.lat),
        layerBottomTag: 'Start of the year',
        connector: `about ${formatMiles(shift.miles)} miles apart`,
        stat: `By ${monthName(shift.closingTo.month)}: back within about ${formatMiles(shift.closingMiles)} miles of ${monthName(shift.from.month)}`,
      }
    : {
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
      };

  const nonzeroWindowMonths = convective.months
    .filter((entry) => entry.count > 0)
    .map((entry) => `${entry.count} in ${monthName(entry.month)}`);
  const windowList = joinWithAnd(nonzeroWindowMonths);
  const windowStart = monthName(convective.months[0].month);
  const windowEnd = monthName(convective.months[convective.months.length - 1].month);
  const windowHeading = discussion
    ? `${convective.total} of ${data.forecastCount} forecasts fell in the ${windowStart} to ${windowEnd} window`
    : `${convective.total} of ${data.forecastCount} forecasts landed in spring's window`;
  const windowHeadingShort =
    convective.total === data.forecastCount
      ? discussion
        ? `All ${plural(convective.total, 'forecast')} fell in the March to June window`
        : `All ${plural(convective.total, 'forecast')} landed in spring's window`
      : windowHeading;
  const windowBody = discussion
    ? `Using March through June as a placeholder window, ${
        convective.total === data.forecastCount
          ? `all ${plural(convective.total, 'forecast')}`
          : `${convective.total} of ${data.forecastCount} forecasts (${convective.sharePercent} percent)`
      } fell inside it: ${windowList}.`
    : `March through June is standing in for convective season. ${
        convective.total === data.forecastCount
          ? `All ${plural(convective.total, 'forecast')} landed inside it`
          : `That window held ${convective.total} of your ${data.forecastCount} forecasts`
      }: ${windowList}.`;

  const gradedDay = data.bestGradedDay;
  const gradedDate = gradedDay ? `${monthName(gradedDay.month)} ${gradedDay.day}` : '';

  const title: YearCopy['title'] = {
    eyebrow: discussion ? '.FORECASTER TYPE...' : 'Your forecaster type',
    kicker: discussion ? 'Issued for 2026' : 'Drumroll, please',
    basisPrefix: discussion ? 'Basis' : 'Why this type',
    note: discussion
      ? 'A type describes how you forecast, not how well. GFC does not score skill from these numbers.'
      : 'This is a habit label, not a skill rating. It comes from how you forecast, not how well.',
    rulesHeading: discussion ? 'How the type is picked' : 'How you got this title',
    rulesIntro: 'First matching rule wins.',
    inputsLabel: 'What the picker read',
    inputLabels: {
      forecasts: 'Forecasts',
      activeMonths: 'Active months',
      focusSpan: 'Focus span',
      busiest: 'Busiest month',
    },
  };

  const card: YearCopy['card'] = {
    eyebrow: discussion ? '.PRODUCTS...' : 'Your share card',
    heading: discussion ? `Your ${data.year} card is ready` : 'Your year, ready to post',
    body: discussion
      ? `Two sizes: story at 1080 by 1920 for vertical feeds, and post at 1080 by 1350 for the grid. Both export as PNG straight from this page.`
      : 'Story size for the feed, post size for the grid. Both save as a crisp PNG straight from this page, with gfcweather.com on the bottom.',
    formats: {
      story: { label: 'Story', dims: '1080 × 1920' },
      post: { label: 'Post', dims: '1080 × 1350' },
    },
    download: (format) => `Download ${format} PNG`,
    replay: 'Replay',
    footnote:
      'No forecast names and no locations appear on the card. It carries your type, totals, hazard mix and focus shift.',
    previewAlt: `Year in Forecasting ${data.year} share card for ${type.title}`,
  };

  return {
    sceneTitles: {
      cover: 'Cover',
      volume: 'The year in numbers',
      rhythm: 'Forecasts by month',
      journey: 'Where focus moved',
      split: 'The shift',
      hazards: 'Hazard mix',
      graded: 'Graded forecasts',
      convective: 'Convective season',
      title: `Your type: ${type.title}`,
      card: 'Share card',
    },
    chrome: {
      brand: 'Year in Forecasting',
      year: String(data.year),
      skipToCard: 'Skip to my card',
      review: 'Review',
      voiceLabel: 'Voice',
      voiceNames: { playful: 'Playful', discussion: 'Discussion' },
      prev: 'Back',
      next: 'Next',
      end: 'End',
      replay: 'Replay',
      navHint: 'Scroll, swipe, or use the arrow keys',
    },
    cover: {
      eyebrow: discussion ? '.SYNOPSIS...' : 'Year in Forecasting',
      year: String(data.year),
      title: 'A year in forecasting',
      lede: coverLede,
      teaseLabel: discussion ? 'Held back until the next panel' : 'Waiting behind the map',
      teases: [
        { label: 'Forecasts', value: '??' },
        { label: 'Forecast days', value: '??' },
        { label: 'Longest streak', value: '??' },
      ],
      cta: discussion ? 'Begin' : 'Start',
      hint: 'Scroll, swipe, tap, or use the arrow keys. One move per scene.',
    },
    volume: buildVolumeCopy(voice, data),
    rhythm,
    journey,
    split: splitCopy,
    hazards: {
      eyebrow: discussion ? '.HAZARDS...' : 'Hazard mix',
      heading: discussion ? 'Which hazard led your year?' : 'Pick your most-used hazard',
      prompt: discussion
        ? 'Before the breakdown: hail, wind, or tornado. Make your call.'
        : 'Pop quiz: which one showed up in your forecasts the most? Hail, wind, or tornado?',
      promptAfter: discussion
        ? 'Ranked from largest share to smallest.'
        : 'Here is how your hazard mix shook out.',
      footnote: discussion
        ? "Hazard mix is each hazard's share of your forecast hazard work this year."
        : 'Hazard mix = how your hazard work split across the three types.',
      options: [
        { key: 'hail', label: 'Hail' },
        { key: 'wind', label: 'Wind' },
        { key: 'tornado', label: 'Tornado' },
      ],
      mixLabel: 'Share of hazard mix',
    },
    graded: {
      eyebrow: discussion ? '.GRADED...' : 'Graded forecasts',
      heading: discussion
        ? `${data.gradedForecasts} forecasts were graded`
        : `${data.gradedForecasts} forecasts got a grade this year`,
      lede: gradedDay
        ? discussion
          ? `The best graded day on record: ${gradedDate}, grade ${gradedDay.grade}, ${gradedDay.hazard}.`
          : `Best graded day: ${gradedDate}. Grade: ${gradedDay.grade}. Hazard: ${gradedDay.hazard}.`
        : '',
      note: discussion
        ? 'Only graded forecasts are included. An ungraded forecast is not a zero, and no average is calculated.'
        : 'No average here. A missing grade is not a zero, so ungraded forecasts stay out of the math.',
      dateLabel: 'Date',
      gradeLabel: 'Grade',
      hazardLabel: 'Hazard',
      bestBadge: 'Best graded day',
    },
    convective: {
      eyebrow: discussion ? '.CONVECTIVE SEASON...' : 'Convective season, sort of',
      badge: 'Placeholder window',
      windowLabel: 'March to June',
      heading: windowHeadingShort,
      body: windowBody,
      footnote:
        'GFC does not tag a convective season yet, so March to June is a labelled stand-in, not a recorded season.',
      totalLabel: 'Forecasts in window',
      monthsLabel: 'March to June by month',
    },
    title,
    card,
  };
};

/** Percent word helper exported for scene chips that need the same phrasing. */
export const shareLabel = (voice: Voice, share: number): string => percentWord(voice, share);

/** Compact month tick label (`Jan`) used by the timeline and charts. */
export const monthTick = monthShort;

/** One-line summary used on the title scene's evidence strip. */
export const describeFocusSpan = (span: { latSpan: number; lonSpan: number } | null): string =>
  span ? `${formatDegrees(span.latSpan)} lat · ${formatDegrees(span.lonSpan)} lon` : 'No centres yet';
