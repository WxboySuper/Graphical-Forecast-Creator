/** Top progress rail, labelled scene dots, and quiet round scene arrows. */
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { YearCopy } from './copy';
import { nextButtonLabel } from './sceneView';
import type { SceneId } from './scenes';

export interface SceneFooterProps {
  copy: YearCopy;
  scenes: SceneId[];
  sceneIndex: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  onGoTo: (index: number) => void;
}

interface SceneDotProps {
  index: number;
  active: boolean;
  label: string;
  onGoTo: (index: number) => void;
}

/** One scene progress dot button with a named label. */
const SceneDot: React.FC<SceneDotProps> = ({ index, active, label, onGoTo }) => (
  <button
    type="button"
    className={`yif-dot${active ? ' is-active' : ''}`}
    aria-label={label}
    title={label}
    aria-current={active ? 'step' : undefined}
    onClick={() => onGoTo(index)}
  >
    <span aria-hidden="true" />
  </button>
);

/** Zero-pads a scene step number for the compact counter. */
const twoDigit = (value: number): string => String(value).padStart(2, '0');

/** Accessible label for the round next button. */
const nextStepLabel = ({ copy, sceneIndex, total }: { copy: YearCopy; sceneIndex: number; total: number }): string => {
  const label = nextButtonLabel({ copy, index: sceneIndex, total });
  return label === copy.chrome.next ? 'Next scene' : label;
};

/** Top progress rail with hint and counter, plus a centred dot rail and round arrows. */
export const SceneFooter: React.FC<SceneFooterProps> = ({
  copy,
  scenes,
  sceneIndex,
  total,
  onPrev,
  onNext,
  onGoTo,
}) => {
  const atStart = sceneIndex === 0;
  const atEnd = sceneIndex === total - 1;
  const progress = `${((sceneIndex + 1) / total) * 100}%`;
  return (
    <div className="yif__footer-shell">
      <div className="yif__progress-row">
        <div className="yif__progress" aria-hidden="true">
          <span style={{ width: progress }} />
        </div>
        <p className="yif__hint">{copy.chrome.navHint}</p>
        <span className="yif__count" aria-live="polite">
          {twoDigit(sceneIndex + 1)} / {twoDigit(total)}
        </span>
      </div>
      <footer className="yif__footer">
        <button
          type="button"
          className="yif-navbtn yif-navbtn--ghost"
          onClick={onPrev}
          disabled={atStart}
          aria-label="Previous scene"
          title={copy.chrome.prev}
        >
          <ArrowLeft size={17} aria-hidden="true" />
        </button>
        <div className="yif__dots" role="group" aria-label="Scenes">
          {scenes.map((id, index) => (
            <SceneDot
              key={id}
              index={index}
              active={index === sceneIndex}
              label={`Go to scene ${index + 1}: ${copy.sceneTitles[id]}`}
              onGoTo={onGoTo}
            />
          ))}
        </div>
        <button
          type="button"
          className="yif-navbtn yif-navbtn--primary"
          onClick={onNext}
          disabled={atEnd}
          aria-label={nextStepLabel({ copy, sceneIndex, total })}
          title={nextButtonLabel({ copy, index: sceneIndex, total })}
        >
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </footer>
    </div>
  );
};
