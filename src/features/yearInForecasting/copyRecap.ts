/** Copy for the recap scenes: hazards, graded day, convective placeholder, type reveal, card, and chrome. */
import type { YearInForecastingData, BestGradedDay } from './fixtures';
import { MONTH_NAMES, joinWithAnd, plural } from './format';
import type { DerivedYear } from './model';
import type { SceneId } from './scenes';
import type { CardFormat, CopyContext, Voice, YearCopy } from './copyTypes';

const HAZARDS_SHARED = {
  options: [
    { key: 'hail', label: 'Hail' },
    { key: 'wind', label: 'Wind' },
    { key: 'tornado', label: 'Tornado' },
  ] as Array<{ key: 'hail' | 'wind' | 'tornado'; label: string }>,
  mixLabel: 'Share of hazard mix',
};

/** Discussion-voice copy for the hazard mix scene. */
const discussionHazardsCopy = (): YearCopy['hazards'] => ({
  ...HAZARDS_SHARED,
  eyebrow: '.HAZARDS...',
  heading: 'Which hazard led your year?',
  prompt: 'Before the breakdown: hail, wind, or tornado. Make your call.',
  promptAfter: 'Ranked from largest share to smallest.',
  footnote: "Hazard mix is each hazard's share of your forecast hazard work this year.",
});

/** Playful copy for the hazard mix scene. */
const playfulHazardsCopy = (): YearCopy['hazards'] => ({
  ...HAZARDS_SHARED,
  eyebrow: 'Hazard mix',
  heading: 'Pick your most-used hazard',
  prompt: 'Pop quiz: which one showed up in your forecasts the most? Hail, wind, or tornado?',
  promptAfter: 'Here is how your hazard mix shook out.',
  footnote: 'Hazard mix = how your hazard work split across the three types.',
});

/** Hazard mix copy for the selected voice. */
export const buildHazardsCopy = ({ voice }: { voice: Voice }): YearCopy['hazards'] =>
  voice === 'discussion' ? discussionHazardsCopy() : playfulHazardsCopy();

/** Month and day of the best graded day, or empty text when none exists. */
const gradedDateText = ({ day }: { day: BestGradedDay | null }): string =>
  day ? `${MONTH_NAMES[day.month]} ${day.day}` : '';

/** Discussion-voice sentence for the best graded day. */
const discussionGradedLede = ({ day }: { day: BestGradedDay | null }): string =>
  day
    ? `The best graded day on record: ${gradedDateText({ day })}, grade ${day.grade}, ${day.hazard}.`
    : '';

/** Playful sentence for the best graded day. */
const playfulGradedLede = ({ day }: { day: BestGradedDay | null }): string =>
  day ? `Best graded day: ${gradedDateText({ day })}. Grade: ${day.grade}. Hazard: ${day.hazard}.` : '';

const GRADED_LABELS = {
  dateLabel: 'Date',
  gradeLabel: 'Grade',
  hazardLabel: 'Hazard',
  bestBadge: 'Best graded day',
};

/** Discussion-voice copy for the graded day scene. */
const discussionGradedCopy = ({ data }: { data: YearInForecastingData }): YearCopy['graded'] => ({
  ...GRADED_LABELS,
  eyebrow: '.GRADED...',
  heading: `${data.gradedForecasts} forecasts were graded`,
  lede: discussionGradedLede({ day: data.bestGradedDay }),
  note: 'Only graded forecasts are included. An ungraded forecast is not a zero, and no average is calculated.',
});

/** Playful copy for the graded day scene. */
const playfulGradedCopy = ({ data }: { data: YearInForecastingData }): YearCopy['graded'] => ({
  ...GRADED_LABELS,
  eyebrow: 'Graded forecasts',
  heading: `${data.gradedForecasts} forecasts got a grade this year`,
  lede: playfulGradedLede({ day: data.bestGradedDay }),
  note: 'No average here. A missing grade is not a zero, so ungraded forecasts stay out of the math.',
});

/** Graded day copy for the selected voice. */
export const buildGradedCopy = ({ voice, data }: { voice: Voice; data: YearInForecastingData }): YearCopy['graded'] =>
  voice === 'discussion' ? discussionGradedCopy({ data }) : playfulGradedCopy({ data });

interface ConvectiveInput {
  data: YearInForecastingData;
  derived: DerivedYear;
}

/** Month and count list for non-empty placeholder window months. */
const windowMonthList = ({ derived }: { derived: DerivedYear }): string =>
  joinWithAnd(
    derived.convective.months
      .filter((entry) => entry.count > 0)
      .map((entry) => `${entry.count} in ${MONTH_NAMES[entry.month]}`),
  );

/** Month range label for the placeholder window. */
const windowRange = ({ derived }: { derived: DerivedYear }): string => {
  const months = derived.convective.months;
  return `${MONTH_NAMES[months[0].month]} to ${MONTH_NAMES[months[months.length - 1].month]}`;
};

/** Headline for the placeholder window totals. */
const convectiveHeading = ({ voice, data, derived }: CopyContext): string => {
  const { total } = derived.convective;
  const count = plural({ count: total, singular: 'forecast' });
  const range = windowRange({ derived });
  if (total === data.forecastCount) {
    return voice === 'discussion'
      ? `All ${count} fell in the ${range} window`
      : `All ${count} landed in the ${range} window`;
  }
  return `${total} of ${data.forecastCount} forecasts ${voice === 'discussion' ? 'fell' : 'landed'} in the ${range} window`;
};

/** Discussion-voice body for the placeholder window. */
const discussionWindowBody = ({ data, derived }: ConvectiveInput): string => {
  const { total, sharePercent } = derived.convective;
  if (total === 0) {
    return `Using ${windowRange({ derived })} as a placeholder window, 0 of ${data.forecastCount} forecasts (0 percent) fell inside it.`;
  }
  const count =
    total === data.forecastCount
      ? `all ${plural({ count: total, singular: 'forecast' })}`
      : `${total} of ${data.forecastCount} forecasts (${sharePercent} percent)`;
  return `Using ${windowRange({ derived })} as a placeholder window, ${count} fell inside it: ${windowMonthList({ derived })}.`;
};

/** Playful body for the placeholder window. */
const playfulWindowBody = ({ data, derived }: ConvectiveInput): string => {
  const { total } = derived.convective;
  if (total === 0) {
    return `${windowRange({ derived })} is standing in for convective season. That window held 0 of your ${data.forecastCount} forecasts.`;
  }
  const intro =
    total === data.forecastCount
      ? `All ${plural({ count: total, singular: 'forecast' })} landed inside it`
      : `That window held ${total} of your ${data.forecastCount} forecasts`;
  return `${windowRange({ derived })} is standing in for convective season. ${intro}: ${windowMonthList({ derived })}.`;
};

/** Convective placeholder copy for the selected voice. */
export const buildConvectiveCopy = (context: CopyContext): YearCopy['convective'] => {
  const { voice, data, derived } = context;
  const discussion = voice === 'discussion';
  const range = windowRange({ derived });
  return {
    eyebrow: discussion ? '.CONVECTIVE SEASON...' : 'Convective season, sort of',
    badge: 'Placeholder window',
    windowLabel: range,
    heading: convectiveHeading(context),
    body: discussion ? discussionWindowBody({ data, derived }) : playfulWindowBody({ data, derived }),
    footnote: `GFC does not tag a convective season yet, so ${range} is a labelled stand-in, not a recorded season.`,
    totalLabel: 'Forecasts in window',
    monthsLabel: `${range} by month`,
  };
};

const TITLE_INPUT_LABELS = {
  forecasts: 'Forecasts',
  activeMonths: 'Active months',
  focusSpan: 'Focus span',
  busiest: 'Busiest month',
};

/** Discussion-voice labels for the forecaster type scene. */
const discussionTitleCopy = ({ data }: { data: YearInForecastingData }): YearCopy['title'] => ({
  eyebrow: '.FORECASTER TYPE...',
  kicker: `Issued for ${data.year}`,
  basisPrefix: 'Basis',
  note: 'A type describes how you forecast, not how well. GFC does not score skill from these numbers.',
  rulesHeading: 'How the type is picked',
  rulesIntro: 'First matching rule wins.',
  inputsLabel: 'What the picker read',
  inputLabels: TITLE_INPUT_LABELS,
});

/** Playful labels for the forecaster type scene. */
const playfulTitleCopy = (): YearCopy['title'] => ({
  eyebrow: 'Your forecaster type',
  kicker: 'Drumroll, please',
  basisPrefix: 'Why this type',
  note: 'This is a habit label, not a skill rating. It comes from how you forecast, not how well.',
  rulesHeading: 'How you got this title',
  rulesIntro: 'First matching rule wins.',
  inputsLabel: 'What the picker read',
  inputLabels: TITLE_INPUT_LABELS,
});

/** Forecaster type labels for the selected voice. */
export const buildTitleCopy = ({ voice, data }: { voice: Voice; data: YearInForecastingData }): YearCopy['title'] =>
  voice === 'discussion' ? discussionTitleCopy({ data }) : playfulTitleCopy();

/** Button label for downloading one card size. */
const downloadLabel = ({ format }: { format: CardFormat }): string => `Download ${format} PNG`;

const CARD_FORMATS = {
  story: { label: 'Story', dims: '1080 × 1920' },
  post: { label: 'Post', dims: '1080 × 1350' },
};

/** Discussion-voice copy for the share card scene. */
const discussionCardCopy = ({ data, derived }: { data: YearInForecastingData; derived: DerivedYear }): YearCopy['card'] => ({
  eyebrow: '.PRODUCTS...',
  heading: `Your ${data.year} card is ready`,
  body: 'Two sizes: story at 1080 by 1920 for vertical feeds, and post at 1080 by 1350 for the grid. Both export as PNG straight from this page.',
  formats: CARD_FORMATS,
  download: (format) => downloadLabel({ format }),
  replay: 'Replay',
  footnote: 'No forecast names and no locations appear on the card. It carries your type, totals, hazard mix and focus shift.',
  previewAlt: `Year in Forecasting ${data.year} share card for ${derived.type.title}`,
});

/** Playful copy for the share card scene. */
const playfulCardCopy = ({ data, derived }: { data: YearInForecastingData; derived: DerivedYear }): YearCopy['card'] => ({
  eyebrow: 'Your share card',
  heading: 'Your year, ready to post',
  body: 'Story size for the feed, post size for the grid. Both save as a crisp PNG straight from this page, with gfcweather.com on the bottom.',
  formats: CARD_FORMATS,
  download: (format) => downloadLabel({ format }),
  replay: 'Replay',
  footnote: 'No forecast names and no locations appear on the card. It carries your type, totals, hazard mix and focus shift.',
  previewAlt: `Year in Forecasting ${data.year} share card for ${derived.type.title}`,
});

/** Share card scene copy for the selected voice. */
export const buildCardCopy = ({ voice, data, derived }: { voice: Voice; data: YearInForecastingData; derived: DerivedYear }): YearCopy['card'] =>
  voice === 'discussion' ? discussionCardCopy({ data, derived }) : playfulCardCopy({ data, derived });

/** Static labels for the stage chrome and navigation. */
export const buildChromeCopy = ({ data }: { data: YearInForecastingData }): YearCopy['chrome'] => ({
  brand: 'Year in Forecasting',
  year: String(data.year),
  skipToCard: 'Skip to my card',
  review: 'Review',
  voiceLabel: 'Voice',
  voiceNames: { playful: 'Playful', discussion: 'Discussion' },
  prev: 'Back',
  next: 'Next',
  end: 'End',
  scenesLabel: 'Scenes',
  goToScene: 'Go to scene',
  replay: 'Replay',
  navHint: 'Scroll, swipe, or use the arrow keys',
});

/** Human scene names for progress dots and the review list. */
export const buildSceneTitles = ({ derived }: { derived: DerivedYear }): Record<SceneId, string> => ({
  cover: 'Cover',
  volume: 'The year in numbers',
  rhythm: 'Forecasts by month',
  journey: 'Where focus moved',
  split: 'The shift',
  hazards: 'Hazard mix',
  graded: 'Graded forecasts',
  convective: 'Convective season',
  title: `Your type: ${derived.type.title}`,
  card: 'Share card',
});
