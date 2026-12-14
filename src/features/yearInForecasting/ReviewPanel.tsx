/**
 * Review drawer for comparing voices and data sets, jumping between scenes, and checking
 * the title rules and data notes without leaving the experience.
 */
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { Voice } from './copy';
import type { DataSetId } from './fixtures';
import { FORECASTER_TYPE_RULES } from './forecasterType';
import type { DerivedYear } from './model';
import { SCENE_LABELS, type SceneId } from './scenes';

export interface ReviewPanelProps {
  voice: Voice;
  onChangeVoice: (voice: Voice) => void;
  dataSet: DataSetId;
  onChangeDataSet: (dataSet: DataSetId) => void;
  reducedMotion: boolean;
  motionForced: boolean;
  onChangeMotionForced: (forced: boolean) => void;
  scenes: SceneId[];
  currentScene: SceneId;
  derived: DerivedYear;
  onJump: (scene: SceneId) => void;
  onClose: () => void;
}

const REVIEW_NOTES = [
  'Fixture data only. Dense sample: 48 forecasts. Sparse sample: 3 forecasts.',
  'Map boundaries come from the vendored Natural Earth and US states files in public/geodata.',
  'Focus dots are coarse monthly centres, not forecast outlines and not location claims.',
  'Convective season uses March to June as a labelled placeholder window.',
  'A missing grade is not zero. Sparse data drops the journey, shift, hazard, and graded scenes.',
  'Title rules read usage and focus patterns only. No rule reads a grade or claims skill.',
  'URLs: ?voice=discussion or ?voice=playful, ?data=sparse, ?motion=reduce.',
];

export const ReviewPanel: React.FC<ReviewPanelProps> = ({
  voice,
  onChangeVoice,
  dataSet,
  onChangeDataSet,
  reducedMotion,
  motionForced,
  onChangeMotionForced,
  scenes,
  currentScene,
  derived,
  onJump,
  onClose,
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return (
    <div className="yif-review-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside
        className="yif-review"
        role="dialog"
        aria-modal="true"
        aria-label="Review controls"
        ref={panelRef}
      >
        <header className="yif-review__head">
          <div>
            <p className="yif-eyebrow">Prototype controls</p>
            <h2>Review</h2>
          </div>
          <button ref={closeRef} type="button" className="yif-icon-btn" onClick={onClose} aria-label="Close review">
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="yif-review__body">
          <section className="yif-review__section">
            <h3>Voice</h3>
            <div className="yif-segmented" role="group" aria-label="Voice">
              {(['playful', 'discussion'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  className={voice === option ? 'is-active' : ''}
                  aria-pressed={voice === option}
                  onClick={() => onChangeVoice(option)}
                >
                  {option === 'playful' ? 'Playful' : 'Discussion'}
                </button>
              ))}
            </div>
          </section>

          <section className="yif-review__section">
            <h3>Data set</h3>
            <div className="yif-segmented" role="group" aria-label="Data set">
              {(['dense', 'sparse'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  className={dataSet === option ? 'is-active' : ''}
                  aria-pressed={dataSet === option}
                  onClick={() => onChangeDataSet(option)}
                >
                  {option === 'dense' ? 'Dense · 48' : 'Sparse · 3'}
                </button>
              ))}
            </div>
          </section>

          <section className="yif-review__section">
            <h3>Motion</h3>
            <label className="yif-review__check">
              <input
                type="checkbox"
                checked={motionForced || reducedMotion}
                disabled={reducedMotion && !motionForced}
                onChange={(event) => onChangeMotionForced(event.target.checked)}
              />
              <span>
                Force reduced motion
                <small>
                  {reducedMotion
                    ? motionForced
                      ? 'On from ?motion=reduce.'
                      : 'On from the system setting.'
                    : 'Off. Scenes and the camera play.'}
                </small>
              </span>
            </label>
          </section>

          <section className="yif-review__section">
            <h3>Jump to a scene</h3>
            <ol className="yif-review__scenes">
              {scenes.map((scene, index) => (
                <li key={scene}>
                  <button
                    type="button"
                    className={scene === currentScene ? 'is-active' : ''}
                    onClick={() => onJump(scene)}
                  >
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    {SCENE_LABELS[scene]}
                  </button>
                </li>
              ))}
            </ol>
          </section>

          <section className="yif-review__section">
            <h3>Title rules ({derived.type.title})</h3>
            <p className="yif-review__note">First matching rule wins. Rules are ordered top to bottom.</p>
            <ol className="yif-rules__list yif-rules__list--review">
              {FORECASTER_TYPE_RULES.map((rule, index) => {
                const matched = index === derived.type.matchedIndex;
                return (
                  <li key={rule.id} className={matched ? 'is-matched' : ''}>
                    <strong>{rule.title}</strong>
                    <span>{rule.rule}</span>
                    {matched ? <em>Matches now: {derived.type.basis}</em> : null}
                  </li>
                );
              })}
            </ol>
          </section>

          <section className="yif-review__section">
            <h3>Notes for reviewers</h3>
            <ul className="yif-review__notes">
              {REVIEW_NOTES.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </section>
        </div>
      </aside>
    </div>
  );
};

export default ReviewPanel;
