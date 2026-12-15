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
    <>
      <footer className="yif__footer">
        <div className="yif__dots" role="group" aria-label="Scenes">
          {scenes.map((id, index) => (
            <button
              key={id}
              type="button"
              className={`yif-dot${index === sceneIndex ? ' is-active' : ''}`}
              aria-label={`Scene ${index + 1}: ${copy.sceneTitles[id]}`}
              aria-current={index === sceneIndex ? 'step' : undefined}
              onClick={() => onGoTo(index)}
            >
              <span aria-hidden="true" />
            </button>
          ))}
        </div>
        <p className="yif__hint">{copy.chrome.navHint}</p>
        <div className="yif__nav">
          <button type="button" className="yif-navbtn yif-navbtn--ghost" onClick={onPrev} disabled={atStart}>
            <ArrowLeft size={17} aria-hidden="true" />
            <span>{copy.chrome.prev}</span>
          </button>
          <span className="yif__count" aria-live="polite">
            {sceneIndex + 1} / {total}
          </span>
          <button type="button" className="yif-navbtn yif-navbtn--primary" onClick={onNext} disabled={atEnd}>
            <span>{nextButtonLabel({ copy, index: sceneIndex, total })}</span>
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
      </footer>
      <div className="yif__progress" aria-hidden="true">
        <span style={{ width: progress }} />
      </div>
    </>
  );
};
