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
  /** The bottom layout hosts the switch in its own header, so only the prompt floats. */
  showSwitch?: boolean;
}

interface WinterLayoutFeedbackState {
  showPrompt: boolean;
  sending: boolean;
  error: string | null;
  dismiss: () => void;
  sendPreference: (preferred: WinterLayout) => Promise<void>;
}

const useWinterLayoutFeedback = (user: AuthBackendUser | null): WinterLayoutFeedbackState => {
  const [showPrompt, setShowPrompt] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dismissedInMemory = useRef(false);
  // Key on the account id: auth providers can hand back a new object for the same account.
  const uid = user?.uid ?? null;
  const activeUid = useRef(uid);
  activeUid.current = uid;

  useEffect(() => {
    setError(null);
    setSending(false);
    if (!uid || !isFeedbackEnabled()) {
      setShowPrompt(false);
      return;
    }
    if (hasSeenPrompt()) return;
    if (dismissedInMemory.current) return;
    setShowPrompt(true);
  }, [uid]);

  const dismiss = () => {
    dismissedInMemory.current = true;
    setError(null);
    markPromptSeen();
    setShowPrompt(false);
  };

  const sendPreference = async (preferred: WinterLayout) => {
    if (!user || sending) return;
    const sentBy = user.uid;
    setSending(true);
    setError(null);
    try {
      await submitFeedback(user, {
        category: 'idea',
        message: `Winter layout preference: ${preferred}.`,
        contactOk: false,
        page: window.location.pathname,
      });
      // A late success for a signed-out account must not hide the prompt from the next one.
      if (activeUid.current === sentBy) dismiss();
    } catch (submitError) {
      if (activeUid.current !== sentBy) return;
      setError(submitError instanceof FeedbackSubmitError ? submitError.message : 'Could not send feedback. Try again.');
    } finally {
      if (activeUid.current === sentBy) setSending(false);
    }
  };

  return { showPrompt, sending, error, dismiss, sendPreference };
};

interface WinterLayoutSwitchProps {
  layout: WinterLayout;
  onLayoutChange: (layout: WinterLayout) => void;
}

export const WinterLayoutSwitch = ({ layout, onLayoutChange }: WinterLayoutSwitchProps) => (
  <div role="group" aria-label="Winter layout" className="flex shrink-0 rounded-md border border-border bg-background/95 p-0.5 text-xs shadow-md backdrop-blur">
    <Button type="button" size="sm" variant={layout === 'sidebar' ? 'default' : 'ghost'} aria-label="Use sidebar layout" aria-pressed={layout === 'sidebar'} onClick={() => onLayoutChange('sidebar')}>
      Sidebar
    </Button>
    <Button type="button" size="sm" variant={layout === 'bottom' ? 'default' : 'ghost'} aria-label="Use bottom tabs layout" aria-pressed={layout === 'bottom'} onClick={() => onLayoutChange('bottom')}>
      Bottom
    </Button>
  </div>
);

interface WinterLayoutFeedbackPromptProps {
  sending: boolean;
  error: string | null;
  onDismiss: () => void;
  onPreference: (layout: WinterLayout) => void;
}

const WinterLayoutFeedbackPrompt = ({ sending, error, onDismiss, onPreference }: WinterLayoutFeedbackPromptProps) => (
  <section aria-labelledby="winter-layout-feedback-title" className="w-[min(20rem,calc(100vw-1.5rem))] rounded-lg border border-border bg-background p-3 text-foreground shadow-lg">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h2 id="winter-layout-feedback-title" className="text-sm font-semibold">Which Winter layout do you prefer?</h2>
        <p className="mt-1 text-xs text-muted-foreground">Your choice goes to the GFC team through the feedback service.</p>
      </div>
      <button type="button" aria-label="Dismiss layout feedback" className="rounded px-1 text-muted-foreground focus-visible:outline focus-visible:outline-2" onClick={onDismiss}>×</button>
    </div>
    <div className="mt-3 flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={sending} onClick={() => onPreference('sidebar')}>Prefer sidebar</Button>
      <Button size="sm" variant="outline" disabled={sending} onClick={() => onPreference('bottom')}>Prefer bottom tabs</Button>
    </div>
    {error ? <p role="alert" className="mt-2 text-xs text-destructive">{error}</p> : null}
  </section>
);

/** Small fixed controls stay above the Winter canvas without taking map focus. */
export const WinterStage3Controls = ({ layout, onLayoutChange, user, showSwitch = true }: WinterStage3ControlsProps) => {
  const feedback = useWinterLayoutFeedback(user);

  return (
    <div data-testid="winter-layout-controls" className={`fixed right-3 z-[60] flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2 ${showSwitch ? 'top-[calc(var(--app-header-height,64px)+0.5rem)]' : 'top-[calc(var(--app-header-height,64px)+4.5rem)]'}`}>
      {showSwitch ? <WinterLayoutSwitch layout={layout} onLayoutChange={onLayoutChange} /> : null}
      {feedback.showPrompt ? (
        <WinterLayoutFeedbackPrompt sending={feedback.sending} error={feedback.error} onDismiss={feedback.dismiss} onPreference={(preferred) => { void feedback.sendPreference(preferred); }} />
      ) : null}
    </div>
  );
};
