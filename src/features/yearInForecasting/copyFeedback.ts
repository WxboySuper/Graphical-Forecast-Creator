/** Feedback lines shown after the busiest-month and top-hazard guesses are locked in. */
import type { HazardSlice, PeakMonthSummary } from './derive';
import { MONTH_NAMES, capitalize, plural } from './format';
import type { Voice } from './copyTypes';

export interface RhythmFeedbackOptions {
  voice: Voice;
  peak: PeakMonthSummary;
  guessedMonth: number | null;
}

export interface HazardFeedbackOptions {
  voice: Voice;
  slices: ReadonlyArray<HazardSlice>;
  guessed: string | null;
}

interface GuessPair {
  guessedMonth: number | null;
  busiestMonth: number;
}

/** Called it or Good try prefix for a playful month guess. */
const playfulRhythmPrefix = ({ guessedMonth, busiestMonth }: GuessPair): string => {
  if (guessedMonth === null) return '';
  return guessedMonth === busiestMonth ? 'Called it. ' : 'Good try. ';
};

/** Playful sentence naming the busiest month and runner-up. */
const playfulRhythmSummary = ({ peak }: { peak: PeakMonthSummary }): string => {
  const { peak: busiest, runnerUp } = peak;
  const next = runnerUp ? `, with ${MONTH_NAMES[runnerUp.month]} next on ${runnerUp.count}` : '';
  return `${MONTH_NAMES[busiest.month]} took it with ${plural({ count: busiest.count, singular: 'forecast' })}${next}.`;
};

/** Extra playful sentence when several months had no forecasts. */
const playfulQuietMonths = ({ quietMonths }: { quietMonths: number }): string =>
  quietMonths >= 3 ? ` The other ${plural({ count: quietMonths, singular: 'month' })} stayed empty.` : '';

/** Full playful feedback for the busiest-month guess. */
const playfulRhythmFeedback = ({ peak, guessedMonth }: { peak: PeakMonthSummary; guessedMonth: number | null }): string => {
  const prefix = playfulRhythmPrefix({ guessedMonth, busiestMonth: peak.peak.month });
  const summary = playfulRhythmSummary({ peak });
  return `${prefix}${summary}${playfulQuietMonths({ quietMonths: peak.quietMonths })}`;
};

/** Discussion-style sentence naming the busiest month and runner-up. */
const discussionRhythmSummary = ({ peak }: { peak: PeakMonthSummary }): string => {
  const { peak: busiest, runnerUp } = peak;
  const ahead = runnerUp ? `, ahead of ${MONTH_NAMES[runnerUp.month]} with ${runnerUp.count}` : '';
  return `${MONTH_NAMES[busiest.month]} led the year with ${plural({ count: busiest.count, singular: 'outlook' })}${ahead}.`;
};

/** Discussion-style verdict on the visitor's month call. */
const discussionRhythmCall = ({ guessedMonth, busiestMonth }: GuessPair): string => {
  if (guessedMonth === null) return '';
  return guessedMonth === busiestMonth ? ' Your call was right.' : ` Your call was ${MONTH_NAMES[guessedMonth]}.`;
};

/** Full discussion-style feedback for the busiest-month guess. */
const discussionRhythmFeedback = ({ peak, guessedMonth }: { peak: PeakMonthSummary; guessedMonth: number | null }): string => {
  const base = discussionRhythmSummary({ peak });
  if (guessedMonth === null) {
    return peak.quietMonths > 0 ? `${base} ${peak.quietMonths} months had no forecasts.` : base;
  }
  return `${base}${discussionRhythmCall({ guessedMonth, busiestMonth: peak.peak.month })}`;
};

/** Feedback line after the busiest-month guess is locked in. */
export const buildRhythmFeedback = ({ voice, peak, guessedMonth }: RhythmFeedbackOptions): string =>
  voice === 'discussion'
    ? discussionRhythmFeedback({ peak, guessedMonth })
    : playfulRhythmFeedback({ peak, guessedMonth });

/** Formats a percentage as "42 percent" or "42%". */
const percentWord = ({ voice, share }: { voice: Voice; share: number }): string =>
  voice === 'discussion' ? `${share} percent` : `${share}%`;

/** Finds the hazard slice matching the visitor's guess. */
const findHazardGuess = ({ slices, guessed }: { slices: ReadonlyArray<HazardSlice>; guessed: string | null }): HazardSlice | null =>
  slices.find((slice) => slice.key === guessed) ?? null;

/** Discussion sentence describing the hazard mix ranking. */
const hazardDiscussionBase = ({ slices }: { slices: ReadonlyArray<HazardSlice> }): string => {
  const top = slices[0];
  const rest = slices
    .slice(1)
    .map((slice) => `${slice.key} at ${percentWord({ voice: 'discussion', share: slice.share })}`)
    .join(' and ');
  const ahead = rest.length > 0 ? `, ahead of ${rest}` : '';
  return `${capitalize({ value: top.key })} led the mix at ${percentWord({ voice: 'discussion', share: top.share })}${ahead}.`;
};

/** Full discussion-style feedback for the hazard guess. */
const discussionHazardFeedback = ({ slices, guessed }: { slices: ReadonlyArray<HazardSlice>; guessed: string | null }): string => {
  const top = slices[0];
  const base = hazardDiscussionBase({ slices });
  const guess = findHazardGuess({ slices, guessed });
  if (guess === null) return base;
  const call = guess.key === top.key ? 'Your call was right.' : `Your call was ${guess.key}.`;
  return `${base} ${call}`;
};

/** Full playful feedback for the hazard guess. */
const playfulHazardFeedback = ({ slices, guessed }: { slices: ReadonlyArray<HazardSlice>; guessed: string | null }): string => {
  const top = slices[0];
  const guess = findHazardGuess({ slices, guessed });
  const leader = capitalize({ value: top.key });
  const lead = `${leader} led your hazard mix with ${top.share}%.`;
  if (guess === null) return lead;
  if (guess.key === top.key) return `Called it. ${lead}`;
  return `Good guess. ${capitalize({ value: guess.key })} showed up at ${guess.share}%, but ${top.key} led the pack with ${top.share}%.`;
};

/** Feedback line after the top-hazard guess is locked in. */
export const buildHazardFeedback = ({ voice, slices, guessed }: HazardFeedbackOptions): string =>
  voice === 'discussion'
    ? discussionHazardFeedback({ slices, guessed })
    : playfulHazardFeedback({ slices, guessed });
