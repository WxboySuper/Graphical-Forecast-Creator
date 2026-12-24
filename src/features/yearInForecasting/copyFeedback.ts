/** Feedback lines shown after the busiest-month and top-hazard guesses are locked in. */
import type { HazardSlice, PeakMonthSummary } from './derive';
import { MONTH_NAMES, capitalize, joinWithAnd, plural } from './format';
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
  busiestMonths: ReadonlyArray<number>;
}

/** Called it or Good try prefix for a playful month guess. */
const playfulRhythmPrefix = ({ guessedMonth, busiestMonths }: GuessPair): string => {
  if (guessedMonth === null) return '';
  return busiestMonths.includes(guessedMonth) ? 'Called it. ' : 'Good try. ';
};

/** Longer ties are counted instead of listing every month. */
const MAX_NAMED_MONTHS = 3;

/** "March and May", or "5 months" for a long tie. */
const tiedMonthNames = ({ leaders }: { leaders: PeakMonthSummary['leaders'] }): string =>
  leaders.length > MAX_NAMED_MONTHS
    ? `${leaders.length} months`
    : joinWithAnd(leaders.map((leader) => MONTH_NAMES[leader.month]));

/** The guessable set: every month sharing the highest count. */
const busiestMonthsOf = ({ peak }: { peak: PeakMonthSummary }): number[] => peak.leaders.map((leader) => leader.month);

/** Playful sentence naming the busiest month and runner-up. */
const playfulRhythmSummary = ({ peak }: { peak: PeakMonthSummary }): string => {
  const { peak: busiest, runnerUp, leaders } = peak;
  if (leaders.length > 1) {
    return `${tiedMonthNames({ leaders })} tied with ${plural({ count: busiest.count, singular: 'forecast' })} each.`;
  }
  const next = runnerUp ? `, with ${MONTH_NAMES[runnerUp.month]} next on ${runnerUp.count}` : '';
  return `${MONTH_NAMES[busiest.month]} took it with ${plural({ count: busiest.count, singular: 'forecast' })}${next}.`;
};

/** Extra playful sentence when several months had no forecasts. */
const playfulQuietMonths = ({ quietMonths }: { quietMonths: number }): string =>
  quietMonths >= 3 ? ` The other ${plural({ count: quietMonths, singular: 'month' })} stayed empty.` : '';

/** Full playful feedback for the busiest-month guess. */
const playfulRhythmFeedback = ({ peak, guessedMonth }: { peak: PeakMonthSummary; guessedMonth: number | null }): string => {
  const prefix = playfulRhythmPrefix({ guessedMonth, busiestMonths: busiestMonthsOf({ peak }) });
  const summary = playfulRhythmSummary({ peak });
  return `${prefix}${summary}${playfulQuietMonths({ quietMonths: peak.quietMonths })}`;
};

/** Discussion-style sentence naming the busiest month and runner-up. */
const discussionRhythmSummary = ({ peak }: { peak: PeakMonthSummary }): string => {
  const { peak: busiest, runnerUp, leaders } = peak;
  if (leaders.length > 1) {
    return `${tiedMonthNames({ leaders })} shared the lead with ${plural({ count: busiest.count, singular: 'outlook' })} each.`;
  }
  const ahead = runnerUp ? `, ahead of ${MONTH_NAMES[runnerUp.month]} with ${runnerUp.count}` : '';
  return `${MONTH_NAMES[busiest.month]} led the year with ${plural({ count: busiest.count, singular: 'outlook' })}${ahead}.`;
};

/** Discussion-style verdict on the visitor's month call. */
const discussionRhythmCall = ({ guessedMonth, busiestMonths }: GuessPair): string => {
  if (guessedMonth === null) return '';
  return busiestMonths.includes(guessedMonth) ? ' Your call was right.' : ` Your call was ${MONTH_NAMES[guessedMonth]}.`;
};

/** Full discussion-style feedback for the busiest-month guess. */
const discussionRhythmFeedback = ({ peak, guessedMonth }: { peak: PeakMonthSummary; guessedMonth: number | null }): string => {
  const base = discussionRhythmSummary({ peak });
  if (guessedMonth === null) {
    return peak.quietMonths > 0 ? `${base} ${plural({ count: peak.quietMonths, singular: 'month' })} had no forecasts.` : base;
  }
  return `${base}${discussionRhythmCall({ guessedMonth, busiestMonths: busiestMonthsOf({ peak }) })}`;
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

/** Hazards sharing the highest recorded percentage. */
const topHazards = ({ slices }: { slices: ReadonlyArray<HazardSlice> }): HazardSlice[] => {
  const highestShare = slices[0]?.share;
  return slices.filter((slice) => slice.share === highestShare);
};

/** Natural-language names for tied top hazards. */
const topHazardNames = ({ leaders }: { leaders: ReadonlyArray<HazardSlice> }): string =>
  joinWithAnd(leaders.map((slice) => capitalize({ value: slice.key })));

/** Discussion sentence describing the hazard mix ranking. */
const hazardDiscussionBase = ({ slices }: { slices: ReadonlyArray<HazardSlice> }): string => {
  const top = slices[0];
  const leaders = topHazards({ slices });
  if (leaders.length > 1) {
    const rest = slices
      .filter((slice) => slice.share < top.share)
      .map((slice) => `${slice.key} at ${percentWord({ voice: 'discussion', share: slice.share })}`)
      .join(' and ');
    const following = rest ? `, followed by ${rest}` : '';
    return `${topHazardNames({ leaders })} shared the lead at ${percentWord({ voice: 'discussion', share: top.share })} each${following}.`;
  }
  const rest = slices
    .slice(1)
    .map((slice) => `${slice.key} at ${percentWord({ voice: 'discussion', share: slice.share })}`)
    .join(' and ');
  const ahead = rest.length > 0 ? `, ahead of ${rest}` : '';
  return `${capitalize({ value: top.key })} led the mix at ${percentWord({ voice: 'discussion', share: top.share })}${ahead}.`;
};

/** Full discussion-style feedback for the hazard guess. */
const discussionHazardFeedback = ({ slices, guessed }: { slices: ReadonlyArray<HazardSlice>; guessed: string | null }): string => {
  const base = hazardDiscussionBase({ slices });
  const guess = findHazardGuess({ slices, guessed });
  if (guess === null) return base;
  const call = topHazards({ slices }).some((leader) => leader.key === guess.key) ? 'Your call was right.' : `Your call was ${guess.key}.`;
  return `${base} ${call}`;
};

/** Full playful feedback for the hazard guess. */
const playfulHazardFeedback = ({ slices, guessed }: { slices: ReadonlyArray<HazardSlice>; guessed: string | null }): string => {
  const top = slices[0];
  const guess = findHazardGuess({ slices, guessed });
  const leaders = topHazards({ slices });
  const tied = leaders.length > 1;
  const leader = capitalize({ value: top.key });
  const names = topHazardNames({ leaders });
  const lead = tied ? `${names} shared the top spot with ${top.share}% each.` : `${leader} led your hazard mix with ${top.share}%.`;
  if (guess === null) return lead;
  if (leaders.some((slice) => slice.key === guess.key)) return `Called it. ${lead}`;
  if (tied) return `Good guess. ${capitalize({ value: guess.key })} showed up at ${guess.share}%, but ${lead}`;
  return `Good guess. ${capitalize({ value: guess.key })} showed up at ${guess.share}%, but ${top.key} led the pack with ${top.share}%.`;
};

/** Feedback line after the top-hazard guess is locked in. */
export const buildHazardFeedback = ({ voice, slices, guessed }: HazardFeedbackOptions): string =>
  voice === 'discussion'
    ? discussionHazardFeedback({ slices, guessed })
    : playfulHazardFeedback({ slices, guessed });
