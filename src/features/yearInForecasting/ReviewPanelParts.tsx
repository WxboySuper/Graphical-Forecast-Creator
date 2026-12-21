/** Presentational building blocks for the review drawer. */
import type { ReactNode, RefObject } from 'react';
import { X } from 'lucide-react';
import { FORECASTER_TYPE_RULES } from './forecasterType';
import { SCENE_LABELS, type SceneId } from './scenes';

interface ReviewHeaderProps {
  closeRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

/** Drawer header with the title and close button. */
export const ReviewHeader: React.FC<ReviewHeaderProps> = ({ closeRef, onClose }) => (
  <header className="yif-review__head">
    <div>
      <p className="yif-eyebrow">Dev controls</p>
      <h2>Review</h2>
    </div>
    <button ref={closeRef} type="button" className="yif-icon-btn" onClick={onClose} aria-label="Close review">
      <X size={20} aria-hidden="true" />
    </button>
  </header>
);

export const REVIEW_NOTES = [
  'Fixture data only. Dense sample: 48 forecasts. Sparse sample: 3 forecasts.',
  'Map boundaries come from the vendored Natural Earth and US states files in public/geodata.',
  'Focus dots are coarse monthly centres, not forecast outlines and not location claims.',
  'Convective season uses April to July as a labelled placeholder window.',
  'A missing grade is not zero. Sparse data drops the journey, shift, hazard, and graded scenes.',
  'Title rules read usage and focus patterns only. No rule reads a grade or claims skill.',
  'URLs: ?voice=discussion or ?voice=playful, ?data=sparse, ?motion=reduce.',
];

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  label: string;
  value: T;
  options: ReadonlyArray<SegmentOption<T>>;
  onChange: (value: T) => void;
}

/** Segmented option control used for voice and data set. */
export function SegmentedControl<T extends string>({ label, value, options, onChange }: SegmentedControlProps<T>) {
  return (
    <div className="yif-segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={value === option.value ? 'is-active' : ''}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Titled section wrapper inside the review drawer. */
export const ReviewSection: React.FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <section className="yif-review__section">
    <h3>{title}</h3>
    {children}
  </section>
);

interface SceneJumpListProps {
  scenes: SceneId[];
  currentScene: SceneId;
  onJump: (scene: SceneId) => void;
}

/** Clickable list of the scenes that are present for the current data. */
export const SceneJumpList: React.FC<SceneJumpListProps> = ({ scenes, currentScene, onJump }) => (
  <ol className="yif-review__scenes">
    {scenes.map((scene, index) => (
      <li key={scene}>
        <button
          type="button"
          className={scene === currentScene ? 'is-active' : ''}
          aria-current={scene === currentScene ? 'step' : undefined}
          onClick={() => onJump(scene)}
        >
          <span>{String(index + 1).padStart(2, '0')}</span>
          {SCENE_LABELS[scene]}
        </button>
      </li>
    ))}
  </ol>
);

interface RuleListProps {
  matchedIndex: number;
  basis: string;
}

/** Ordered title rules with the matching rule highlighted. */
export const ReviewRuleList: React.FC<RuleListProps> = ({ matchedIndex, basis }) => (
  <>
    <p className="yif-review__note">First matching rule wins. Rules are ordered top to bottom.</p>
    <ol className="yif-rules__list yif-rules__list--review">
      {FORECASTER_TYPE_RULES.map((rule, index) => {
        const matched = index === matchedIndex;
        return (
          <li key={rule.id} className={matched ? 'is-matched' : ''}>
            <strong>{rule.title}</strong>
            <span>{rule.rule}</span>
            {matched ? <em>Matches now: {basis}</em> : null}
          </li>
        );
      })}
    </ol>
  </>
);

interface MotionToggleProps {
  reducedMotion: boolean;
  motionForced: boolean;
  onChangeMotionForced: (forced: boolean) => void;
}

/** Human status line for the reduced-motion checkbox. */
const motionStatus = ({ reducedMotion, motionForced }: { reducedMotion: boolean; motionForced: boolean }): string => {
  if (!reducedMotion) return 'Off. Scenes and the camera play.';
  return motionForced ? 'On from ?motion=reduce.' : 'On from the system setting.';
};

/** Checkbox for forcing reduced motion during review. */
export const MotionToggle: React.FC<MotionToggleProps> = ({ reducedMotion, motionForced, onChangeMotionForced }) => (
  <label className="yif-review__check">
    <input
      type="checkbox"
      checked={motionForced || reducedMotion}
      disabled={reducedMotion && !motionForced}
      onChange={(event) => onChangeMotionForced(event.target.checked)}
    />
    <span>
      Force reduced motion
      <small>{motionStatus({ reducedMotion, motionForced })}</small>
    </span>
  </label>
);

/** Bulleted data and implementation notes for reviewers. */
export const ReviewNotes: React.FC<{ notes: ReadonlyArray<string> }> = ({ notes }) => (
  <ul className="yif-review__notes">
    {notes.map((note) => (
      <li key={note}>{note}</li>
    ))}
  </ul>
);
