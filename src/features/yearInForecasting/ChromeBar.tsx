/** Top chrome inside the stage: brand mark, voice switch, review trigger, and skip-to-card. */
import { ArrowRight, SlidersHorizontal } from 'lucide-react';
import { CLOUD_MARK_PATH, CLOUD_MARK_STROKE_WIDTH, CLOUD_MARK_VIEWBOX } from './brand';
import type { Voice, YearCopy } from './copy';

const VOICE_OPTIONS = ['playful', 'discussion'] as const;

/** Inline GFC cloud mark used in the stage header. */
const CloudMark: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    viewBox={`${CLOUD_MARK_VIEWBOX.x} ${CLOUD_MARK_VIEWBOX.y} ${CLOUD_MARK_VIEWBOX.width} ${CLOUD_MARK_VIEWBOX.height}`}
    aria-hidden="true"
    focusable="false"
  >
    <path
      d={CLOUD_MARK_PATH}
      fill="none"
      stroke="currentColor"
      strokeWidth={CLOUD_MARK_STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export interface ChromeBarProps {
  copy: YearCopy;
  voice: Voice;
  reviewOpen: boolean;
  onChangeVoice: (voice: Voice) => void;
  onOpenReview: () => void;
  onSkipToCard: () => void;
}

/** Top chrome inside the stage: brand, voice switch, review, and skip to card. */
export const ChromeBar: React.FC<ChromeBarProps> = ({
  copy,
  voice,
  reviewOpen,
  onChangeVoice,
  onOpenReview,
  onSkipToCard,
}) => (
  <header className="yif__chrome">
    <div className="yif__brand">
      <span className="yif__brand-mark">
        <CloudMark className="yif__brand-cloud" />
      </span>
      <span className="yif__brand-copy">
        <span className="yif__brand-name">{copy.chrome.brand}</span>
        <span className="yif__brand-year">{copy.chrome.year}</span>
      </span>
    </div>
    <div className="yif__chrome-actions">
      <div className="yif-voice-switch" role="group" aria-label={copy.chrome.voiceLabel}>
        {VOICE_OPTIONS.map((option) => (
          <button
            key={option}
            type="button"
            className={voice === option ? 'is-active' : ''}
            aria-pressed={voice === option}
            onClick={() => onChangeVoice(option)}
          >
            {copy.chrome.voiceNames[option]}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="yif-chip-btn"
        onClick={onOpenReview}
        aria-expanded={reviewOpen}
        aria-haspopup="dialog"
      >
        <SlidersHorizontal size={15} aria-hidden="true" />
        <span>{copy.chrome.review}</span>
      </button>
      <button type="button" className="yif-skip-btn" onClick={onSkipToCard}>
        <span>{copy.chrome.skipToCard}</span>
        <ArrowRight size={15} aria-hidden="true" />
      </button>
    </div>
  </header>
);
