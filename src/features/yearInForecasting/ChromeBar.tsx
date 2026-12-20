/** Top chrome inside the stage: brand mark, voice switch, review trigger, and skip-to-card. */
import { ArrowRight, Cloud, SlidersHorizontal } from 'lucide-react';
import type { Voice, YearCopy } from './copy';

const VOICE_OPTIONS = ['playful', 'discussion'] as const;

export interface ChromeBarProps {
  copy: YearCopy;
  voice: Voice;
  reviewOpen: boolean;
  showReview: boolean;
  onChangeVoice: (voice: Voice) => void;
  onOpenReview: () => void;
  onSkipToCard: () => void;
}

/** Top chrome inside the stage: brand, voice switch, review, and skip to card. */
export const ChromeBar: React.FC<ChromeBarProps> = ({
  copy,
  voice,
  reviewOpen,
  showReview,
  onChangeVoice,
  onOpenReview,
  onSkipToCard,
}) => (
  <header className="yif__chrome">
    <div className="yif__brand">
      <span className="yif__brand-mark">
        <Cloud className="yif__brand-cloud" size={19} strokeWidth={2.2} aria-hidden="true" />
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
      {showReview ? (
        <button
          type="button"
          className="yif-chip-btn"
          onClick={onOpenReview}
          aria-label={copy.chrome.review}
          aria-expanded={reviewOpen}
          aria-haspopup="dialog"
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>{copy.chrome.review}</span>
        </button>
      ) : null}
      <button type="button" className="yif-skip-btn" onClick={onSkipToCard} aria-label={copy.chrome.skipToCard}>
        <span>{copy.chrome.skipToCard}</span>
        <ArrowRight size={15} aria-hidden="true" />
      </button>
    </div>
  </header>
);
