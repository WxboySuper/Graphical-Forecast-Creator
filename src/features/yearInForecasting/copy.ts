/**
 * Copy for the two voices. "discussion" reads like a meteorologist's forecast discussion;
 * "playful" is friendly with some humour. Every number comes in as an argument from the data,
 * so the copy never states a figure the data does not carry.
 */
export type Voice = 'discussion' | 'playful';

export const VOICES: Voice[] = ['discussion', 'playful'];

export const isVoice = (value: string | null): value is Voice => value === 'discussion' || value === 'playful';

export type Copy = {
  coverEyebrow: string;
  coverTitle: string;
  coverLede: string;
  coverTease: string;
  skip: string;
  next: string;
  volumeKicker: string;
  volumeLine: (forecasts: number, days: number) => string;
  streakLine: (days: number) => string;
  monthsKicker: string;
  monthsLine: (peakMonth: string, peakCount: number) => string;
  seasonPlaceholder: string;
  seasonLine: (inSeason: number, total: number, percent: number | null) => string;
  shiftKicker: string;
  shiftLine: (km: number | null, direction: string | null, monthName: string) => string;
  shiftPeak: (monthName: string, km: number, direction: string) => string;
  shiftNote: string;
  shiftSweepLabel: string;
  hazardKicker: string;
  hazardPrompt: string;
  hazardReveal: (guess: string, top: string, right: boolean) => string;
  hazardHint: string;
  gradedKicker: string;
  gradedLine: (graded: number, total: number) => string;
  gradedMissing: (missing: number) => string;
  gradedBest: (date: string, grade: string, hazard: string) => string;
  titleKicker: string;
  titleLine: (tag: string) => string;
  titleRulesHeading: string;
  titleSmallNote: string;
  shareKicker: string;
  shareLine: string;
  shareHelp: string;
  exportStory: string;
  exportPost: string;
  exportBusy: string;
  exportFailed: string;
  reviewToggle: string;
  voiceLabel: string;
  dataNote: string;
};

const DISCUSSION: Copy = {
  coverEyebrow: 'Synopsis · 2026',
  coverTitle: 'A year of forecasts, reviewed for the record.',
  coverLede: 'This discussion covers what you issued, where your focus went, and what the record shows so far.',
  coverTease: 'Synopsis continues.',
  skip: 'Skip to my card',
  next: 'Continue',
  volumeKicker: 'Issuance',
  volumeLine: (forecasts, days) => `You issued ${forecasts} forecasts across ${days} forecast days.`,
  streakLine: (days) => `Longest continuous run of forecast activity: ${days} ${days === 1 ? 'day' : 'days'}.`,
  monthsKicker: 'Seasonal distribution',
  monthsLine: (peakMonth, peakCount) => `Activity peaked in ${peakMonth} with ${peakCount} forecasts.`,
  seasonPlaceholder: 'Convective season (placeholder window, March to June)',
  seasonLine: (inSeason, total, percent) =>
    percent === null
      ? `${inSeason} of ${total} forecasts fell in the placeholder window. Too few forecasts for a percentage.`
      : `${inSeason} of ${total} forecasts (${percent}%) fell in the placeholder window.`,
  shiftKicker: 'Focus movement',
  shiftLine: (km, direction, monthName) =>
    km === null || direction === null
      ? `Through ${monthName}, your focus has not moved from its January position.`
      : `Through ${monthName}, your focus sits about ${km.toLocaleString('en-US')} km ${direction} of its January position.`,
  shiftPeak: (monthName, km, direction) =>
    `Furthest point of the year: ${monthName}, about ${km.toLocaleString('en-US')} km ${direction} of January.`,
  shiftNote: 'Each point is the coarse centre of that month’s forecast areas. Not a polygon.',
  shiftSweepLabel: 'Month of the year',
  hazardKicker: 'Hazard mix',
  hazardPrompt: 'Before the mix is shown: which hazard led your year?',
  hazardReveal: (guess, top, right) =>
    right ? `Your guess of ${guess} matches the record.` : `You guessed ${guess}. ${top} led the record.`,
  hazardHint: 'Choose one to reveal the mix.',
  gradedKicker: 'Verification',
  gradedLine: (graded, total) => `${graded} of ${total} forecasts have a grade on record.`,
  gradedMissing: (missing) => `${missing} forecasts have no grade yet. A missing grade is not a zero.`,
  gradedBest: (date, grade, hazard) => `Best graded day: ${date}, ${grade}, ${hazard}.`,
  titleKicker: 'Your forecaster type',
  titleLine: (tag) => `${tag}, from your own record.`,
  titleRulesHeading: 'How this title was picked',
  titleSmallNote: 'Titles describe what you did, not how well you did. Grades are not used.',
  shareKicker: 'Share card',
  shareLine: 'Your year, ready to post.',
  shareHelp: 'Export a PNG. Nothing waits on an animation.',
  exportStory: 'Export story (1080 × 1920)',
  exportPost: 'Export post (1080 × 1350)',
  exportBusy: 'Rendering…',
  exportFailed: 'Export failed. Try again.',
  reviewToggle: 'Review: all scenes',
  voiceLabel: 'Voice',
  dataNote: 'Prototype: fixture data, not your history.',
};

const PLAYFUL: Copy = {
  coverEyebrow: 'Your 2026, wrapped',
  coverTitle: 'Here comes your forecasting year!',
  coverLede: 'Grab a coffee. We dug through your forecasts to find the good stuff.',
  coverTease: 'Something shifted this year. Want to see what?',
  skip: 'Skip to my card',
  next: 'Keep going',
  volumeKicker: 'The big count',
  volumeLine: (forecasts, days) => `${forecasts} forecasts! Across ${days} forecast days. Busy you.`,
  streakLine: (days) => `Your longest streak: ${days} ${days === 1 ? 'day' : 'days'} in a row. Nice run.`,
  monthsKicker: 'When you got busy',
  monthsLine: (peakMonth, peakCount) => `${peakMonth} was your big month with ${peakCount} forecasts.`,
  seasonPlaceholder: 'Spring storm season (placeholder: March to June)',
  seasonLine: (inSeason, total, percent) =>
    percent === null
      ? `${inSeason} of your ${total} forecasts landed in the placeholder season. Small crowd, so no percent.`
      : `${inSeason} of your ${total} forecasts (${percent}%) landed in the placeholder season. Storm szn!`,
  shiftKicker: 'Where your focus wandered',
  shiftLine: (km, direction, monthName) =>
    km === null || direction === null
      ? `Through ${monthName}, your focus has stayed right where it started.`
      : `Through ${monthName}, your focus wandered about ${km.toLocaleString('en-US')} km ${direction} from January.`,
  shiftPeak: (monthName, km, direction) =>
    `Your farthest wander: ${monthName}, about ${km.toLocaleString('en-US')} km ${direction} from January.`,
  shiftNote: 'Dots are rough centres of each month’s areas. Not the exact shapes.',
  shiftSweepLabel: 'Slide through the year',
  hazardKicker: 'The hazard lineup',
  hazardPrompt: 'Quick guess before the reveal: which hazard ran your year?',
  hazardReveal: (guess, top, right) =>
    right ? `Called it: ${guess} it is!` : `So close! You said ${guess}, but ${top} took the crown.`,
  hazardHint: 'Pick one to reveal.',
  gradedKicker: 'Report card',
  gradedLine: (graded, total) => `${graded} of ${total} forecasts have a grade. Others are still waiting.`,
  gradedMissing: (missing) => `${missing} forecasts have no grade yet. Ungraded is not a zero, promise.`,
  gradedBest: (date, grade, hazard) => `Your best graded day: ${date}, ${grade}, ${hazard}!`,
  titleKicker: 'Your forecaster title',
  titleLine: (tag) => `${tag}. Earned by your forecasts, not by a grade.`,
  titleRulesHeading: 'How we picked your title',
  titleSmallNote: 'A title describes your habits. It is not a score.',
  shareKicker: 'Share it',
  shareLine: 'Post your wrap-up!',
  shareHelp: 'Save a PNG and post it wherever you like.',
  exportStory: 'Save story (1080 × 1920)',
  exportPost: 'Save post (1080 × 1350)',
  exportBusy: 'Making it…',
  exportFailed: 'That did not save. Try again?',
  reviewToggle: 'Review: all scenes',
  voiceLabel: 'Voice',
  dataNote: 'Prototype: fixture data, not your history.',
};

export const COPY: Record<Voice, Copy> = { discussion: DISCUSSION, playful: PLAYFUL };
