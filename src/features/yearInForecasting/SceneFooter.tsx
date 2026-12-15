/** Bottom navigation: scene dots, arrow buttons, counter, and the progress line. */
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

/** One scene progress dot button. */
const SceneDot: React.FC<SceneDotProps> = ({ index, active, label, onGoTo }) => (
  <button
    type="button"
    className={`yif-dot${active ? ' is-active' : ''}`}
    aria-label={label}
    aria-current={active ? 'step' : undefined}
    onClick={() => onGoTo(index)}
  >
    <span aria-hidden="true" />
  </button>
);

/** Bottom navigation with scene dots, counter, arrows, and progress line. */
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
      <footer className="yif__footer">
        <div className="yif__dots" role="group" aria-label="Scenes">
          {scenes.map((id, index) => (
            <SceneDot
              key={id}
              index={index}
              active={index === sceneIndex}
              label={`Scene ${index + 1}: ${copy.sceneTitles[id]}`}
              onGoTo={onGoTo}
            />
          ))}
        </div>
        <p className="yif__hint">{copy.chrome.navHint}</p>
        <div className="yif__nav">
          <button type="button" className="yif-navbtn yif-navbtn--ghost" onClick={onPrev} disabled={atStart}>
            <ArrowLeft size={17} aria-hidden="true" />
            {copy.chrome.prev}
          </button>
          <span className="yif__count" aria-live="polite">
            {sceneIndex + 1} / {total}
          </span>
          <button type="button" className="yif-navbtn yif-navbtn--primary" onClick={onNext} disabled={atEnd}>
            {nextButtonLabel({ copy, index: sceneIndex, total })}
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
      </footer>
      <div className="yif__progress" aria-hidden="true">
        <span style={{ width: progress }} />
      </div>
    </div>
  );
};
