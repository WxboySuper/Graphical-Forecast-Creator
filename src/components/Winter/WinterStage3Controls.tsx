import { useEffect, useRef, useState } from 'react';
import type { AuthBackendUser } from '../../auth/AuthBackend';
import { isFeedbackEnabled } from '../../config/feedback';
import { submitFeedback, FeedbackSubmitError } from '../../lib/feedbackClient';
import type { WinterLayout } from '../../pages/WinterPage';
import { Button } from '../ui/button';

const FEEDBACK_SEEN_KEY = 'gfc-winter-layout-feedback-v1';

const hasSeenPrompt = (): boolean => {
  try {
    return localStorage.getItem(FEEDBACK_SEEN_KEY) === '1';
  } catch {
    return false;
  }
};

const markPromptSeen = (): void => {
  try {
    localStorage.setItem(FEEDBACK_SEEN_KEY, '1');
  } catch {
    // The component's state still keeps this prompt dismissed for this visit.
  }
};

interface WinterStage3ControlsProps {
  layout: WinterLayout;
  onLayoutChange: (layout: WinterLayout) => void;
  user: AuthBackendUser | null;
}

/** Small fixed controls stay above the Winter canvas without taking map focus. */
export const WinterStage3Controls = ({ layout, onLayoutChange, user }: WinterStage3ControlsProps) => {
  const [showPrompt, setShowPrompt] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dismissedInMemory = useRef(false);

  useEffect(() => {
    if (user && isFeedbackEnabled() && !hasSeenPrompt() && !dismissedInMemory.current) setShowPrompt(true);
  }, [user]);

  const dismiss = () => {
    dismissedInMemory.current = true;
    markPromptSeen();
    setShowPrompt(false);
  };

  const sendPreference = async (preferred: WinterLayout) => {
    if (!user || sending) return;
    setSending(true);
    setError(null);
    try {
      await submitFeedback(user, {
        category: 'idea',
        message: `Winter layout preference: ${preferred}.`,
        contactOk: false,
        page: window.location.pathname,
      });
      dismiss();
    } catch (submitError) {
      setError(submitError instanceof FeedbackSubmitError ? submitError.message : 'Could not send feedback. Try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed right-3 top-[4.25rem] z-[60] flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2">
      <div role="group" aria-label="Winter layout" className="flex rounded-md border border-border bg-background/95 p-1 shadow-md backdrop-blur">
        <Button type="button" size="sm" variant={layout === 'sidebar' ? 'default' : 'ghost'} aria-label="Use sidebar layout" aria-pressed={layout === 'sidebar'} onClick={() => onLayoutChange('sidebar')}>
          Sidebar
        </Button>
        <Button type="button" size="sm" variant={layout === 'bottom' ? 'default' : 'ghost'} aria-label="Use bottom tabs layout" aria-pressed={layout === 'bottom'} onClick={() => onLayoutChange('bottom')}>
          Bottom tabs
        </Button>
      </div>
      {showPrompt ? (
        <section aria-labelledby="winter-layout-feedback-title" className="w-[min(20rem,calc(100vw-1.5rem))] rounded-lg border border-border bg-background p-3 text-foreground shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="winter-layout-feedback-title" className="text-sm font-semibold">Which Winter layout do you prefer?</h2>
              <p className="mt-1 text-xs text-muted-foreground">Your choice goes to the GFC team through the feedback service.</p>
            </div>
            <button type="button" aria-label="Dismiss layout feedback" className="rounded px-1 text-muted-foreground focus-visible:outline focus-visible:outline-2" onClick={dismiss}>×</button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={sending} onClick={() => void sendPreference('sidebar')}>Prefer sidebar</Button>
            <Button size="sm" variant="outline" disabled={sending} onClick={() => void sendPreference('bottom')}>Prefer bottom tabs</Button>
          </div>
          {error ? <p role="alert" className="mt-2 text-xs text-destructive">{error}</p> : null}
        </section>
      ) : null}
    </div>
  );
};
