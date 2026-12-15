/**
 * Survey answer form; separated from the dialog shell to keep nesting shallow.
 */
import React from 'react';
import { LoaderCircle, Send } from 'lucide-react';
import { FEEDBACK_MAX_LENGTH, FEEDBACK_MIN_LENGTH } from '../../config/feedback';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';

export interface PremiumUpgradeSurveyFormProps {
  message: string;
  onMessageChange: (value: string) => void;
  onDismiss: () => void;
  onDefer: () => void;
  onSubmit: () => void;
  canSubmit: boolean;
  sending: boolean;
  error: string | null;
}

/** Renders the titled survey form and footer actions. */
export const PremiumUpgradeSurveyForm: React.FC<PremiumUpgradeSurveyFormProps> = ({
  message,
  onMessageChange,
  onDismiss,
  onDefer,
  onSubmit,
  canSubmit,
  sending,
  error,
}) => {
  const trimmedLength = message.trim().length;

  return (
    <>
      <DialogHeader>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Premium survey
        </p>
        <DialogTitle>
          Why&apos;d you upgrade? What would make Premium worth more?
        </DialogTitle>
        <DialogDescription>
          Thanks for upgrading to Premium. We have just one optional question, and it should take under a minute. Answer if you&apos;d like, or skip it. Either is fine.
        </DialogDescription>
      </DialogHeader>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSubmit || sending) return;
          onSubmit();
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor="premium-upgrade-survey-message" className="text-sm font-medium">
            Your answer
          </label>
          <Textarea
            id="premium-upgrade-survey-message"
            value={message}
            onChange={(event) => onMessageChange(event.target.value)}
            maxLength={FEEDBACK_MAX_LENGTH}
            rows={5}
            placeholder="A sentence or two is enough."
          />
          <p className="text-xs text-muted-foreground">
            {trimmedLength < FEEDBACK_MIN_LENGTH
              ? `At least ${FEEDBACK_MIN_LENGTH} characters`
              : `${message.length}/${FEEDBACK_MAX_LENGTH}`}
          </p>
          <p className="text-xs text-muted-foreground">
            Your answer goes to the GFC team and isn&apos;t shown with your name or email. We only use it to decide what to improve in Premium.
          </p>
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2 sm:gap-2">
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onDefer}>
              Not now
            </Button>
            <Button type="button" variant="outline" onClick={onDismiss}>
              Don&apos;t ask again
            </Button>
          </div>
          <Button type="submit" disabled={!canSubmit}>
            {sending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
            Submit
          </Button>
        </DialogFooter>
      </form>
    </>
  );
};

export default PremiumUpgradeSurveyForm;
