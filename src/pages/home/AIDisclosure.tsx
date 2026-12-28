import React from 'react';
import { Bot } from 'lucide-react';
import { useFeedback } from '../../components/Feedback/FeedbackContext';
import { isFeedbackEnabled } from '../../config/feedback';

interface AIDisclosureProps {
  /** `card` is the classic home boxed notice. `footer` is a quiet line for the concept home. */
  variant?: 'card' | 'footer';
}

const discordLink = (
  <a
    href="https://discord.gg/SGk37rg8sz"
    target="_blank"
    rel="noopener noreferrer"
    className="underline transition-colors hover:text-foreground"
  >
    GFC Support Discord
  </a>
);

const githubLink = (
  <a
    href="https://github.com/WxboySuper/Graphical-Forecast-Creator/issues"
    target="_blank"
    rel="noopener noreferrer"
    className="underline transition-colors hover:text-foreground"
  >
    GitHub Issues
  </a>
);

/** Maintainer note kept at the bottom of the home page without dominating the product message. */
const AIDisclosure: React.FC<AIDisclosureProps> = ({ variant = 'card' }) => {
  const { openFeedback } = useFeedback();
  const feedbackEnabled = isFeedbackEnabled();

  const reportSentence = feedbackEnabled ? (
    <>
      If you encounter a problem, please send it through the{' '}
      <button
        type="button"
        onClick={openFeedback}
        className="underline transition-colors hover:text-foreground"
      >
        feedback form
      </button>
      . You can also use the {discordLink}, or {githubLink}.
    </>
  ) : (
    <>
      If you encounter a problem, please report it via the {discordLink} or {githubLink}.
    </>
  );

  const text = (
    <>
      <span className="font-medium text-foreground">AI Development Disclosure:</span>{' '}
      AI was used in the development of this project. All code has been reviewed by the maintainer
      (Alex / WeatherboySuper) to ensure quality and correctness; however, bugs or issues may still
      be present. {reportSentence}
    </>
  );

  if (variant === 'footer') {
    return (
      <p className="home-concept-disclosure">
        <Bot className="h-4 w-4" />
        <span>{text}</span>
      </p>
    );
  }

  return (
    <div className="home-disclosure">
      <Bot className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/70" />
      <p className="leading-relaxed">{text}</p>
    </div>
  );
};

export default AIDisclosure;
