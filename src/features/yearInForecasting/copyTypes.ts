/** Shared types for the two-voice copy deck. */
import type { YearInForecastingData } from './fixtures';
import type { DerivedYear } from './model';
import type { SceneId } from './scenes';

export type Voice = 'playful' | 'discussion';

export const DEFAULT_VOICE: Voice = 'playful';

/** Reads the ?voice switch; anything other than "discussion" is playful. */
export const resolveVoice = (value: string | null | undefined): Voice =>
  value === 'discussion' ? 'discussion' : 'playful';

export type CardFormat = 'story' | 'post';

export interface CopyContext {
  voice: Voice;
  data: YearInForecastingData;
  derived: DerivedYear;
}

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
    scenesLabel: string;
    goToScene: string;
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
