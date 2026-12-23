/**
 * Review drawer for comparing voices and data sets, jumping between scenes, and checking
 * the title rules and data notes without leaving the experience.
 */
import { useRef } from 'react';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';
import type { Voice } from './copy';
import type { DataSetId } from './fixtures';
import type { DerivedYear } from './model';
import type { SceneId } from './scenes';
import {
  MotionToggle,
  REVIEW_NOTES,
  ReviewHeader,
  ReviewNotes,
  ReviewRuleList,
  ReviewSection,
  SceneJumpList,
  SegmentedControl,
  type SegmentOption,
} from './ReviewPanelParts';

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

const VOICE_OPTIONS: ReadonlyArray<SegmentOption<Voice>> = [
  { value: 'playful', label: 'Playful' },
  { value: 'discussion', label: 'Discussion' },
];

const DATA_OPTIONS: ReadonlyArray<SegmentOption<DataSetId>> = [
  { value: 'dense', label: 'Dense · 48' },
  { value: 'sparse', label: 'Sparse · 3' },
];

/** Review drawer with voice, data, motion, scene jump, rules, and notes. */
export const ReviewPanel: React.FC<ReviewPanelProps> = (props) => {
  const { voice, onChangeVoice, dataSet, onChangeDataSet, scenes, currentScene, derived, onJump, onClose } = props;
  const closeRef = useRef<HTMLButtonElement>(null);
  const { setModalRef } = useModalFocusTrap({ active: true, onClose });

  return (
    <div className="yif-review-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="yif-review" role="dialog" aria-modal="true" aria-label="Review controls" ref={setModalRef}>
        <ReviewHeader closeRef={closeRef} onClose={onClose} />
        <div className="yif-review__body">
          <ReviewSection title="Voice">
            <SegmentedControl label="Voice" value={voice} options={VOICE_OPTIONS} onChange={onChangeVoice} />
          </ReviewSection>
          <ReviewSection title="Data set">
            <SegmentedControl label="Data set" value={dataSet} options={DATA_OPTIONS} onChange={onChangeDataSet} />
          </ReviewSection>
          <ReviewSection title="Motion">
            <MotionToggle
              reducedMotion={props.reducedMotion}
              motionForced={props.motionForced}
              onChangeMotionForced={props.onChangeMotionForced}
            />
          </ReviewSection>
          <ReviewSection title="Jump to a scene">
            <SceneJumpList scenes={scenes} currentScene={currentScene} onJump={onJump} />
          </ReviewSection>
          <ReviewSection title={`Title rules (${derived.type.title})`}>
            <ReviewRuleList matchedIndex={derived.type.matchedIndex} basis={derived.type.basis} />
          </ReviewSection>
          <ReviewSection title="Notes for reviewers">
            <ReviewNotes notes={REVIEW_NOTES} />
          </ReviewSection>
        </div>
      </aside>
    </div>
  );
};

export default ReviewPanel;
