import { useEffect, useState } from 'react';
import { Button } from '../components/ui/button';
import { useEntitlement } from './EntitlementProvider';

const day = 86400000;

function wasDismissed(key: string): boolean {
  try { return window.localStorage.getItem(key) === '1'; }
  catch { return false; }
}

function storeDismissal(key: string) {
  try { window.localStorage.setItem(key, '1'); }
  catch { /* The component still remembers dismissal for this visit. */ }
}

export function PremiumTrialReminder() {
  const { premiumTrialEnabled, billingStatus, trialEnd, trialReminderKey, openBillingPortal } = useEntitlement();
  const [dismissed, setDismissed] = useState<string>();
  const [error, setError] = useState<string>();
  const [opening, setOpening] = useState(false);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!premiumTrialEnabled || billingStatus !== 'trialing') return;
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, [premiumTrialEnabled, billingStatus]);

  if (!premiumTrialEnabled || !trialEnd || !trialReminderKey) return null;
  const remaining = trialEnd.getTime() - now;
  const paused = billingStatus === 'paused';
  const stage = paused ? 'paused' : remaining <= 3 * day ? 'three-days' : 'seven-days';
  if (!paused && (billingStatus !== 'trialing' || remaining <= 0 || remaining > 7 * day)) return null;
  const key = `gfc.trial.reminder.${trialReminderKey}.${stage}`;
  if (dismissed === key || wasDismissed(key)) return null;

  const addCard = async () => {
    setOpening(true);
    setError(undefined);
    try {
      await openBillingPortal(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to open Stripe.');
    } finally {
      setOpening(false);
    }
  };

  return (
    <aside aria-label="Premium trial reminder" className="flex flex-wrap items-center gap-2 border-b bg-background p-3 text-sm">
      <p>
        {paused ? 'Premium paused after your trial ended on ' : 'Your Premium trial ends on '}
        {trialEnd.toLocaleDateString()}.
        {' '}You only pay if you add a card. {paused ? 'Adding a card resumes paid Premium. Your saved products are still available to view.' : 'Without a card, Premium pauses at the end.'}
      </p>
      <Button size="sm" disabled={opening} onClick={() => void addCard()}>{paused ? 'Add a card and resume' : 'Manage renewal card'}</Button>
      <Button size="sm" variant="ghost" onClick={() => {
        setDismissed(key);
        storeDismissal(key);
      }}>Dismiss</Button>
      {error ? <p role="alert">{error}</p> : null}
    </aside>
  );
}
