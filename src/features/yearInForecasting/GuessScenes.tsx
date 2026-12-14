/**
 * The two guess-and-reveal scenes: busiest month and top hazard.
 *
 * Both hold their answer back until the visitor makes a call (or skips the guess), then
 * reveal with calm bar growth. Under reduced motion the answer appears at once with no
 * growth animation. Nothing is revealed automatically, so the interaction stays real.
 */
import { useEffect, useState, type ElementType } from 'react';
import { CloudHail, Tornado, Wind } from 'lucide-react';
import { buildHazardFeedback, buildRhythmFeedback } from './copy';
import type { HazardKey } from './fixtures';
import { monthName, monthShort, plural } from './format';
import type { SceneProps } from './sceneTypes';

export interface RhythmSceneProps extends SceneProps {
  /** Called once the chart is revealed so the map world can spotlight the busiest month. */
  onHighlight: (months: number[] | null) => void;
}

export const RhythmScene: React.FC<RhythmSceneProps> = ({
  data,
  derived,
  copy,
  voice,
  onHighlight,
}) => {
  const [guess, setGuess] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const peak = derived.peak;
  const max = Math.max(1, ...data.months.map((month) => month.forecasts));

  const lockGuess = (month: number | null) => {
    if (revealed || !peak) return;
    setGuess(month);
    setRevealed(true);
    onHighlight([peak.peak.month]);
  };

  const feedback = revealed && peak ? buildRhythmFeedback(voice, peak, guess) : '';
  const correct = revealed && guess !== null && peak !== null && guess === peak.peak.month;

  return (
    <div className="yif-copy yif-rhythm">
      <p className="yif-eyebrow">{copy.rhythm.eyebrow}</p>
      <h1 id="yif-heading-rhythm" className="yif-title">
        {copy.rhythm.heading}
      </h1>
      <p className="yif-lede">{revealed ? copy.rhythm.promptAfter : copy.rhythm.prompt}</p>

      <div
        className={`yif-chart${revealed ? ' is-revealed' : ''}`}
        role="group"
        aria-label={copy.rhythm.countsCaption}
      >
        {data.months.map((month) => {
          const isPeak = revealed && peak !== null && month.month === peak.peak.month;
          const isGuess = guess === month.month;
          const isLow = month.forecasts === 0;
          const heightPercent = revealed
            ? month.forecasts === 0
              ? 3
              : Math.max(8, (month.forecasts / max) * 100)
            : 9;
          const columnClass = [
            'yif-chart__col',
            isPeak ? 'is-peak' : '',
            isGuess ? 'is-guessed' : '',
            isLow ? 'is-low' : '',
            revealed ? 'is-locked' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <button
              key={month.month}
              type="button"
              className={columnClass}
              onClick={() => lockGuess(month.month)}
              tabIndex={revealed ? -1 : 0}
              aria-label={
                revealed
                  ? `${monthName(month.month)}: ${plural(month.forecasts, 'forecast')}${isPeak ? ', busiest month' : ''}`
                  : `${monthName(month.month)}: lock in this guess`
              }
              aria-pressed={revealed ? undefined : isGuess}
            >
              <span className="yif-chart__count" aria-hidden="true">
                {revealed ? month.forecasts : '?'}
              </span>
              <span className="yif-chart__track" aria-hidden="true">
                <span
                  className="yif-chart__bar"
                  style={{
                    height: `${heightPercent}%`,
                    transitionDelay: revealed ? `${month.month * 42}ms` : '0ms',
                  }}
                />
              </span>
              <span className="yif-chart__month" aria-hidden="true">
                {monthShort(month.month)}
              </span>
            </button>
          );
        })}
      </div>

      {!revealed ? (
        <div className="yif-rhythm__actions">
          <button type="button" className="yif-btn yif-btn--ghost" onClick={() => lockGuess(null)}>
            {copy.rhythm.skipGuess}
          </button>
        </div>
      ) : (
        <p
          className={`yif-feedback${guess === null ? '' : correct ? ' is-correct' : ' is-wrong'}`}
          role="status"
        >
          {guess !== null ? (
            <span className="yif-feedback__tag">
              {copy.rhythm.yourCall}: {monthName(guess)}
            </span>
          ) : null}
          {feedback}
        </p>
      )}
    </div>
  );
};

const HAZARD_ICONS: Record<HazardKey, ElementType> = {
  hail: CloudHail,
  wind: Wind,
  tornado: Tornado,
};

export const HazardScene: React.FC<SceneProps> = ({ derived, copy, voice, reducedMotion }) => {
  const [guess, setGuess] = useState<HazardKey | null>(null);
  const [grown, setGrown] = useState(false);
  const hazards = derived.hazards ?? [];

  useEffect(() => {
    if (guess === null) return undefined;
    if (reducedMotion) {
      setGrown(true);
      return undefined;
    }
    const timer = window.setTimeout(() => setGrown(true), 60);
    return () => window.clearTimeout(timer);
  }, [guess, reducedMotion]);

  if (hazards.length === 0) return null;
  const top = hazards[0];
  const feedback = guess ? buildHazardFeedback(voice, hazards, guess) : '';

  return (
    <div className="yif-copy yif-hazards">
      <p className="yif-eyebrow">{copy.hazards.eyebrow}</p>
      <h1 id="yif-heading-hazards" className="yif-title">
        {copy.hazards.heading}
      </h1>
      <p className="yif-lede">{guess === null ? copy.hazards.prompt : copy.hazards.promptAfter}</p>

      {guess === null ? (
        <div className="yif-options" role="group" aria-label={copy.hazards.heading}>
          {copy.hazards.options.map((option) => {
            const Icon = HAZARD_ICONS[option.key];
            return (
              <button
                key={option.key}
                type="button"
                className={`yif-option yif-option--${option.key}`}
                onClick={() => setGuess(option.key)}
              >
                <span className="yif-option__icon" aria-hidden="true">
                  <Icon size={26} strokeWidth={1.9} />
                </span>
                <span className="yif-option__label">{option.label}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="yif-hazard-results">
          <p className="yif-hazard-results__caption">{copy.hazards.mixLabel}</p>
          <ul className="yif-hazard-bars">
            {hazards.map((slice, index) => {
              const Icon = HAZARD_ICONS[slice.key];
              const label = copy.hazards.options.find((option) => option.key === slice.key)?.label ?? slice.key;
              return (
                <li
                  key={slice.key}
                  className={`yif-hazard-row yif-hazard-row--${slice.key}${
                    slice.key === top.key ? ' is-top' : ''
                  }${guess === slice.key ? ' is-picked' : ''}`}
                >
                  <span className="yif-hazard-row__icon" aria-hidden="true">
                    <Icon size={22} strokeWidth={1.9} />
                  </span>
                  <span className="yif-hazard-row__label">{label}</span>
                  <span className="yif-hazard-row__track" aria-hidden="true">
                    <span
                      className="yif-hazard-row__fill"
                      style={{
                        width: `${grown ? slice.share : 0}%`,
                        transitionDelay: `${index * 110}ms`,
                      }}
                    />
                  </span>
                  <span className="yif-hazard-row__value">{slice.share}%</span>
                </li>
              );
            })}
          </ul>
          <p
            className={`yif-feedback${guess === top.key ? ' is-correct' : ' is-wrong'}`}
            role="status"
          >
            {feedback}
          </p>
        </div>
      )}

      <p className="yif-footnote">{copy.hazards.footnote}</p>
    </div>
  );
};
