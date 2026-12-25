/**
 * The two guess-and-reveal scenes: busiest month and top hazard.
 *
 * Both hold their answer back until the visitor makes a call (or skips the guess), then
 * reveal with calm bar growth. When a year has no busiest month yet, the rhythm chart reveals
 * immediately without a guess, highlight, or feedback so the scene never becomes a dead end.
 * Under reduced motion the answer appears at once with no growth animation.
 */
import { useEffect, useState, type ElementType } from 'react';
import { CloudHail, Tornado, Wind } from 'lucide-react';
import { trackEvent } from '../../lib/telemetry/events';
import { buildHazardFeedback, buildRhythmFeedback, type Voice, type YearCopy } from './copy';
import type { HazardKey, MonthlyFocus } from './fixtures';
import type { HazardSlice, PeakMonthSummary } from './derive';
import { MONTH_NAMES, MONTH_SHORT, plural } from './format';
import type { SceneProps } from './sceneTypes';

export interface RhythmSceneProps extends SceneProps {
  /** Called once the chart is revealed so the map world can spotlight the busiest month. */
  onHighlight: (months: number[] | null) => void;
}

interface RhythmColumnProps {
  month: MonthlyFocus;
  revealed: boolean;
  peakMonths: ReadonlyArray<number>;
  guessedMonth: number | null;
  onPick: (month: number) => void;
  max: number;
}

/** Bar height percentage for a month column, before and after reveal. */
const columnHeight = ({ month, revealed, max }: { month: MonthlyFocus; revealed: boolean; max: number }): number => {
  if (!revealed) return 9;
  if (month.forecasts === 0) return 3;
  return Math.max(8, (month.forecasts / max) * 100);
};

/** Builds the class list for one month column. */
const columnClass = ({ month, revealed, peakMonths, guessedMonth }: RhythmColumnProps): string =>
  [
    'yif-chart__col',
    revealed && peakMonths.includes(month.month) ? 'is-peak' : '',
    guessedMonth === month.month ? 'is-guessed' : '',
    revealed && month.forecasts === 0 ? 'is-low' : '',
    revealed ? 'is-locked' : '',
  ]
    .filter(Boolean)
    .join(' ');

/** Accessible label for a month column, hiding counts until reveal. */
const columnLabel = ({ month, revealed, isPeak }: { month: MonthlyFocus; revealed: boolean; isPeak: boolean }): string => {
  if (!revealed) return `${MONTH_NAMES[month.month]}: lock in this guess`;
  const suffix = isPeak ? ', busiest month' : '';
  return `${MONTH_NAMES[month.month]}: ${plural({ count: month.forecasts, singular: 'forecast' })}${suffix}`;
};

/** One clickable month column in the busiest-month chart. */
const RhythmColumn: React.FC<RhythmColumnProps> = (props) => {
  const { month, revealed, peakMonths, guessedMonth, onPick, max } = props;
  const isPeak = revealed && peakMonths.includes(month.month);
  const height = `${columnHeight({ month, revealed, max })}%`;
  const delay = revealed ? `${month.month * 28}ms` : '0ms';
  return (
    <button
      type="button"
      className={columnClass(props)}
      onClick={() => onPick(month.month)}
      aria-disabled={revealed}
      tabIndex={revealed ? -1 : 0}
      aria-label={columnLabel({ month, revealed, isPeak })}
      aria-pressed={revealed ? undefined : guessedMonth === month.month}
    >
      <span className="yif-chart__count" aria-hidden="true">
        {revealed ? month.forecasts : '?'}
      </span>
      <span className="yif-chart__track" aria-hidden="true">
        <span className="yif-chart__bar" style={{ height, transitionDelay: delay }} />
      </span>
      <span className="yif-chart__month" aria-hidden="true">
        {MONTH_SHORT[month.month]}
      </span>
    </button>
  );
};

/** Feedback line shown after the month guess is locked in. */
const rhythmFeedbackFor = ({
  revealed,
  peak,
  voice,
  guess,
}: {
  revealed: boolean;
  peak: PeakMonthSummary | null;
  voice: Voice;
  guess: number | null;
}): string => {
  if (!revealed || !peak) return '';
  return buildRhythmFeedback({ voice, peak, guessedMonth: guess });
};

/** Month name shown above the guess feedback, or an empty tag. */
const callTagFor = ({ guess }: { guess: number | null }): string => (guess === null ? '' : MONTH_NAMES[guess]);

/** Correct or wrong styling suffix for the guess feedback box. */
const rhythmClassFor = ({ guess, peak }: { guess: number | null; peak: PeakMonthSummary | null }): string => {
  if (guess === null) return '';
  return peak?.leaders.some((leader) => leader.month === guess) ? ' is-correct' : ' is-wrong';
};

interface RhythmResultProps {
  revealed: boolean;
  copy: YearCopy;
  feedback: string;
  feedbackClass: string;
  callTag: string;
  onSkip: () => void;
}

/** Shows the skip control before reveal, then the guess feedback. */
const RhythmResult: React.FC<RhythmResultProps> = ({ revealed, copy, feedback, feedbackClass, callTag, onSkip }) => {
  if (!revealed) {
    return (
      <div className="yif-rhythm__actions">
        <button type="button" className="yif-btn yif-btn--ghost" onClick={onSkip}>
          {copy.rhythm.skipGuess}
        </button>
      </div>
    );
  }
  if (!feedback && !callTag) return null;
  return (
    <p className={`yif-feedback${feedbackClass}`} role="status">
      {callTag ? (
        <span className="yif-feedback__tag">
          {copy.rhythm.yourCall}: {callTag}
        </span>
      ) : null}
      {feedback}
    </p>
  );
};

/** Busiest-month guess and chart reveal. */
export const RhythmScene: React.FC<RhythmSceneProps> = ({ data, derived, copy, voice, onHighlight }) => {
  const [guess, setGuess] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const { peak } = derived;
  const chartRevealed = peak === null || revealed;
  const max = Math.max(1, ...data.months.map((month) => month.forecasts));

  /** Locks a month guess (or skips) and reveals the chart. */
  const lockGuess = (month: number | null) => {
    if (revealed || !peak) return;
    trackEvent('year_in_forecasting_guess', month === null ? 'month-skip' : 'month-guess');
    setGuess(month);
    setRevealed(true);
    onHighlight(peak.leaders.map((leader) => leader.month));
  };

  return (
    <div className="yif-rhythm">
      <div className="yif-rhythm__head">
        <div>
          <p className="yif-eyebrow">{copy.rhythm.eyebrow}</p>
          <h1 id="yif-heading-rhythm" className="yif-title yif-title--display">
            {copy.rhythm.heading}
          </h1>
        </div>
        <p className="yif-lede">{chartRevealed ? copy.rhythm.promptAfter : copy.rhythm.prompt}</p>
      </div>

      <div className={`yif-chart${chartRevealed ? ' is-revealed' : ''}`} role="group" aria-label={copy.rhythm.countsCaption}>
        {data.months.map((month) => (
          <RhythmColumn
            key={month.month}
            month={month}
            max={max}
            revealed={chartRevealed}
            peakMonths={peak?.leaders.map((leader) => leader.month) ?? []}
            guessedMonth={guess}
            onPick={lockGuess}
          />
        ))}
      </div>

      <RhythmResult
        revealed={chartRevealed}
        copy={copy}
        feedback={rhythmFeedbackFor({ revealed: chartRevealed, peak, voice, guess })}
        feedbackClass={rhythmClassFor({ guess, peak })}
        callTag={callTagFor({ guess })}
        onSkip={() => lockGuess(null)}
      />
    </div>
  );
};

const HAZARD_ICONS: Record<HazardKey, ElementType> = {
  hail: CloudHail,
  wind: Wind,
  tornado: Tornado,
};

const HAZARD_LABELS: Record<HazardKey, string> = {
  hail: 'Hail',
  wind: 'Wind',
  tornado: 'Tornado',
};

/** One hazard choice button with its icon and accent colour. */
const HazardOptionButton: React.FC<{ hazard: HazardKey; onPick: (hazard: HazardKey) => void }> = ({ hazard, onPick }) => {
  const Icon = HAZARD_ICONS[hazard];
  return (
    <button type="button" className={`yif-option yif-option--${hazard}`} onClick={() => onPick(hazard)}>
      <span className="yif-option__icon" aria-hidden="true">
        <Icon size={26} strokeWidth={1.9} />
      </span>
      <span className="yif-option__label">{HAZARD_LABELS[hazard]}</span>
    </button>
  );
};

interface HazardBarRowProps {
  slice: HazardSlice;
  grown: boolean;
  isTop: boolean;
  picked: boolean;
  index: number;
}

/** One hazard mix row with label, animated fill, and share. */
const HazardBarRow: React.FC<HazardBarRowProps> = ({ slice, grown, isTop, picked, index }) => {
  const Icon = HAZARD_ICONS[slice.key];
  const classes = ['yif-hazard-row', `yif-hazard-row--${slice.key}`, isTop ? 'is-top' : '', picked ? 'is-picked' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <li className={classes}>
      <span className="yif-hazard-row__icon" aria-hidden="true">
        <Icon size={22} strokeWidth={1.9} />
      </span>
      <span className="yif-hazard-row__label">{HAZARD_LABELS[slice.key]}</span>
      <span className="yif-hazard-row__track" aria-hidden="true">
        <span
          className="yif-hazard-row__fill"
          style={{ width: `${grown ? slice.share : 0}%`, transitionDelay: `${index * 80}ms` }}
        />
      </span>
      <span className="yif-hazard-row__value">{slice.share}%</span>
    </li>
  );
};

/** Flips to true shortly after a hazard guess so bars can grow. */
const useHazardGrow = ({ guess, reducedMotion }: { guess: HazardKey | null; reducedMotion: boolean }): boolean => {
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    if (guess === null) return undefined;
    if (reducedMotion) {
      setGrown(true);
      return undefined;
    }
    const timer = window.setTimeout(() => setGrown(true), 40);
    return () => window.clearTimeout(timer);
  }, [guess, reducedMotion]);
  return grown;
};

/** Feedback line shown after the hazard guess is locked in. */
const hazardFeedbackFor = ({
  guess,
  hazards,
  voice,
}: {
  guess: HazardKey | null;
  hazards: ReadonlyArray<HazardSlice>;
  voice: Voice;
}): string => {
  if (!guess) return '';
  return buildHazardFeedback({ voice, slices: hazards, guessed: guess });
};

/** Row of hazard option buttons shown before a guess. */
const HazardChoices: React.FC<{ copy: YearCopy; onPick: (hazard: HazardKey) => void }> = ({ copy, onPick }) => (
  <div className="yif-options" role="group" aria-label={copy.hazards.heading}>
    {copy.hazards.options.map((option) => (
      <HazardOptionButton key={option.key} hazard={option.key} onPick={onPick} />
    ))}
  </div>
);

interface HazardResultsProps {
  copy: YearCopy;
  hazards: ReadonlyArray<HazardSlice>;
  guess: HazardKey;
  grown: boolean;
  feedback: string;
}

/** Hazard mix bars and verdict shown after a guess. */
const HazardResults: React.FC<HazardResultsProps> = ({ copy, hazards, guess, grown, feedback }) => {
  const highestShare = Math.max(...hazards.map((hazard) => hazard.share));
  const verdict = hazards.find((hazard) => hazard.key === guess)?.share === highestShare ? ' is-correct' : ' is-wrong';
  return (
    <div className="yif-hazard-results">
      <p className="yif-hazard-results__caption">{copy.hazards.mixLabel}</p>
      <ul className="yif-hazard-bars">
        {hazards.map((slice, index) => (
          <HazardBarRow
            key={slice.key}
            slice={slice}
            grown={grown}
            isTop={slice.share === highestShare}
            picked={guess === slice.key}
            index={index}
          />
        ))}
      </ul>
      <p className={`yif-feedback${verdict}`} role="status">
        {feedback}
      </p>
    </div>
  );
};

/** Top-hazard guess and mix reveal. */
export const HazardScene: React.FC<SceneProps> = ({ derived, copy, voice, reducedMotion }) => {
  const [guess, setGuess] = useState<HazardKey | null>(null);
  const grown = useHazardGrow({ guess, reducedMotion });
  const hazards = derived.hazards ?? [];
  if (hazards.length === 0) return null;

  /** Records a top-hazard guess before revealing the mix. */
  const pickHazard = (hazard: HazardKey) => {
    trackEvent('year_in_forecasting_guess', 'hazard-guess');
    setGuess(hazard);
  };

  return (
    <div className="yif-hazards">
      <div className="yif-hazards__head">
        <p className="yif-eyebrow">{copy.hazards.eyebrow}</p>
        <h1 id="yif-heading-hazards" className="yif-title yif-title--display">
          {copy.hazards.heading}
        </h1>
        <p className="yif-lede">{guess === null ? copy.hazards.prompt : copy.hazards.promptAfter}</p>
      </div>
      {guess === null ? (
        <HazardChoices copy={copy} onPick={pickHazard} />
      ) : (
        <HazardResults
          copy={copy}
          hazards={hazards}
          guess={guess}
          grown={grown}
          feedback={hazardFeedbackFor({ guess, hazards, voice })}
        />
      )}
      <p className="yif-footnote">{copy.hazards.footnote}</p>
    </div>
  );
};
