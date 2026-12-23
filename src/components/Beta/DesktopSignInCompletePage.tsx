/**
 * /desktop-sign-in/complete: receives the ticket in the URL fragment from the desktop app, removes it from the address
 * bar at once, redeems it with Clerk's ticket strategy, and opens the account page.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { useSignIn } from '../../auth/clerkUiAdapter';
import { isBetaClerkD1Mode } from '../../lib/betaApi';
import { parseTicketFragment } from './desktopSignIn';

const INCOMPLETE_ERROR = 'This sign-in link is incomplete. Start sign-in again from GFC desktop.';
const FAILED_ERROR = 'We could not finish signing in. The sign-in link may have expired. Start sign-in again from GFC desktop.';

/** Mounted only in Clerk mode, because the Clerk hooks need ClerkProvider. */
const RedeemDesktopTicket: React.FC = () => {
  const navigate = useNavigate();
  const { status } = useAuth();
  const { signIn } = useSignIn();
  const captured = useRef(false);
  const ticketRef = useRef<string | null>(null);
  const redeemed = useRef(false);
  const [error, setError] = useState<string | null>(null);

  // First thing on the page: take the ticket out of the fragment so it never stays in history or the address bar.
  useEffect(() => {
    if (captured.current) return;
    captured.current = true;
    ticketRef.current = parseTicketFragment(window.location.hash);
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
  }, []);

  useEffect(() => {
    if (status === 'loading') return;
    if (status === 'signed_in') {
      navigate('/account', { replace: true });
      return;
    }
    if (redeemed.current) return;
    redeemed.current = true;
    const ticket = ticketRef.current;
    if (!ticket) {
      setError(INCOMPLETE_ERROR);
      return;
    }
    void (async () => {
      try {
        const { error: createError } = await signIn.create({ strategy: 'ticket', ticket });
        if (createError || signIn.status !== 'complete') throw new Error('ticket was not accepted');
        await signIn.finalize({ navigate: () => navigate('/account', { replace: true }) });
      } catch {
        // Clerk's raw error stays out of the UI. Retry advice is enough here.
        setError(FAILED_ERROR);
      }
    })();
  }, [navigate, signIn, status]);

  if (error) {
    return <div className="gfc-auth__error p-6" role="alert">{error}</div>;
  }
  return <p className="p-6" role="status">Finishing sign-in…</p>;
};

const DesktopSignInCompletePage: React.FC = () => (
  isBetaClerkD1Mode()
    ? <RedeemDesktopTicket />
    : <p className="p-6">Desktop sign-in is not available here. Use the GFC website to sign in.</p>
);

export default DesktopSignInCompletePage;
