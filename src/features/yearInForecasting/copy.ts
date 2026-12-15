/**
 * Both voices for the Year in Forecasting prototype.
 * "discussion" writes the year like a forecast discussion.
 * "playful" is friendlier and allows a joke.
 * Copy uses {token} placeholders filled from the fixture data at render time.
 */
import type { SceneId } from './derive';

export type Voice = 'discussion' | 'playful';

export interface SceneCopy {
  kicker: string;
  heading: string;
  body: string;
}

export interface VoiceCopy extends Record<SceneId, SceneCopy> {
  guessRight: string;
  guessWrong: string;
}

export const VOICE_COPY: Record<Voice, VoiceCopy> = {
  discussion: {
    cover: {
      kicker: 'Year in Forecasting. 2026.',
      heading: 'THE PLATES PART.',
      body: 'A year of forecasts, issued one day at a time. Two layers carried it: what you forecast, against the year that kept moving underneath. The numbers are in here somewhere. They come out one layer at a time.',
    },
    volume: {
      kicker: 'Volume',
      heading: '{forecasts} FORECASTS ISSUED.',
      body: 'Across {days} forecast days, with a longest streak of {streak} consecutive days. The count is the count. Nothing in this recap inflates it.',
    },
    guess: {
      kicker: 'Forecast the year',
      heading: 'TOP HAZARD. CALL IT.',
      body: 'Three hazards shared the year. Name the one that led your boards before the fault slips.',
    },
    guessRight: 'Correct call. {topHazard} led the mix at {topShare}% of forecasts. The fault agrees with you.',
    guessWrong: 'Not quite. {topHazard} led the mix at {topShare}% of forecasts. The year kept its own counsel on that one.',
    rhythm: {
      kicker: 'The seasonal pattern',
      heading: 'THE YEAR BY MONTH.',
      body: '{windowForecasts} of {forecasts} forecasts landed in the {windowLabel} window, our labelled placeholder for convective season. Monthly counts sit below, January first. The longest streak ran {streak} days.',
    },
    map: {
      kicker: 'Focus track',
      heading: 'THE CENTRE MOVED NORTH.',
      body: 'Each point is the coarse centre of one month of forecast areas, joined in order. The centres spanned {latRange} degrees of latitude this year, furthest north in high summer, then walking back south into autumn. Points are monthly centres, not outlines.',
    },
    'best-day': {
      kicker: 'Best graded day',
      heading: '{bestDate}. {bestGrade}.',
      body: 'The highest graded forecast of the year was a {bestHazard} forecast on {bestDate}, graded {bestGrade}. {graded} forecasts carried a grade this year. The rest are ungraded, which is not the same as failed.',
    },
    title: {
      kicker: 'Your title',
      heading: '{title}',
      body: 'Worked out from your own counts, with the rules listed under the title. It describes what you forecast. It makes no claim about how well.',
    },
    card: {
      kicker: 'Share card',
      heading: 'TAKE THE YEAR WITH YOU.',
      body: 'Story and post sizes, exported straight from this page. The card carries your title and your counts, and nothing about where you forecast.',
    },
  },
  playful: {
    cover: {
      kicker: 'Your 2026, in boxes',
      heading: 'Your year shifted.',
      body: 'Two layers, one year, zero dashboards. Your forecasts are in here. We are going to slip the layers apart and show you, one satisfying reveal at a time.',
    },
    volume: {
      kicker: 'The big numbers',
      heading: 'You showed up {forecasts} times.',
      body: 'That is {days} forecast days all in, and your longest no-day-off streak hit {streak} days. Counted properly. No rounding up to make it punchier.',
    },
    guess: {
      kicker: 'Your turn',
      heading: 'Which hazard ran your year?',
      body: 'Quick detour before the reveal. Hail, wind, or tornado: pick the one you forecast most. Trust your gut. It has seen your year, even if your memory has not.',
    },
    guessRight: 'Called it. {topHazard} led your mix at {topShare}%. The fault line salutes you.',
    guessWrong: 'Oof. Close, but {topHazard} quietly led the mix at {topShare}%. The fault knew all along.',
    rhythm: {
      kicker: 'Month by month',
      heading: 'The year, in twelve bars.',
      body: 'The {windowLabel} stretch is our placeholder for convective season. It held {windowForecasts} of your {forecasts} forecasts. Your longest streak ran {streak} days, which counts as coming back after the day off.',
    },
    map: {
      kicker: 'Where you looked',
      heading: 'Your focus took a summer road trip.',
      body: 'One dot per month, joined in order, never a polygon. Winter sat low. High summer pushed {latRange} degrees of latitude north of the low point. Autumn strolled back down again.',
    },
    'best-day': {
      kicker: 'Best day, graded',
      heading: '{bestDate} cleaned up.',
      body: 'A {bestHazard} forecast, graded {bestGrade}. Best grade you handed out all year, out of {graded} graded forecasts. The ungraded ones are not failures. They are just ungraded.',
    },
    title: {
      kicker: 'The official-ish verdict',
      heading: '{title}',
      body: 'We ran your numbers through very serious rules and we wrote the rules under the title so you can argue with them. This describes what you chased. It is not a skill score, and nobody is handing out grades here.',
    },
    card: {
      kicker: 'Your card',
      heading: 'Take it with you.',
      body: 'Story or post size, downloaded as a PNG from this page. Title and counts travel. Forecast names and locations stay home.',
    },
  },
};

/** Fills {token} placeholders in a copy string. Unknown tokens stay as written. */
export const fillCopy = (text: string, tokens: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => (key in tokens ? String(tokens[key]) : match));
