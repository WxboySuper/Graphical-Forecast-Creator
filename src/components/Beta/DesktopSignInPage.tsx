/**
 * /desktop-sign-in: the page the desktop app opens in the default browser. Signed-out visitors sign in with Clerk and
 * return here. Signed-in visitors confirm with one click, which sends a one-minute ticket to the loopback address.
 */
import React, { useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import ClerkAuthLayout from './ClerkAuthLayout';
import { Button } from '../ui/button';
import { useAuth } from '../../auth/AuthProvider';
import { fetchBetaApi, isBetaClerkD1Mode } from '../../lib/betaApi';
import { desktopCallbackUrl, isDesktopTicket, openDesktopCallback, parseDesktopSignInRequest, type DesktopSignInRequest } from './desktopSignIn';
import './BetaAuthCard.css';

const CONTINUE_ERROR = 'We could not start the sign-in. Please try again in a moment.';

const Notice: React.FC<{ title: string; text?: string }> = ({ title, text }) => (
  <section className="gfc-auth" aria-labelledby="desktop-sign-in-notice">
    <div className="gfc-auth__heading">
      <p className="gfc-auth__eyebrow">Graphical Forecast Creator</p>
      <h2 id="desktop-sign-in-notice" className="gfc-auth__title">{title}</h2>
      {text ? <p className="gfc-auth__lede">{text}</p> : null}
    </div>
  </section>
);

const ContinueToDesktop: React.FC<{ request: DesktopSignInRequest }> = ({ request }) => {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleContinue = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetchBetaApi('/api/desktop/sign-in-ticket', { method: 'POST' });
      const body = response.ok ? ((await response.json()) as { ticket?: unknown }) : null;
      if (!body || typeof body.ticket !== 'string' || !isDesktopTicket(body.ticket)) throw new Error('no ticket');
      openDesktopCallback(desktopCallbackUrl({ ...request, ticket: body.ticket }));
    } catch {
      // The raw response is never shown. The desktop app's log keeps the details it needs.
      setBusy(false);
      setError(CONTINUE_ERROR);
    }
  };

  return (
    <section className="gfc-auth" aria-labelledby="desktop-sign-in-title">
      <div className="gfc-auth__heading">
        <p className="gfc-auth__eyebrow">Graphical Forecast Creator</p>
        <h2 id="desktop-sign-in-title" className="gfc-auth__title">Finish signing in to GFC desktop</h2>
        <p className="gfc-auth__lede">
          Signed in as <strong>{user?.email ?? 'your account'}</strong>. Continue to return to the desktop app.
        </p>
      </div>
      <Button className="w-full justify-center" onClick={handleContinue} disabled={busy}>
        {busy ? 'Continuing…' : 'Continue to GFC desktop'}
      </Button>
      {error ? <div className="gfc-auth__error" role="alert">{error}</div> : null}
    </section>
  );
};

const DesktopSignInPage: React.FC = () => {
  const location = useLocation();
  const { status } = useAuth();
  const request = useMemo(() => parseDesktopSignInRequest(location.search), [location.search]);

  if (!isBetaClerkD1Mode()) {
    return <Notice title="Desktop sign-in is not available here" text="Use the GFC website to sign in." />;
  }
  if (!request) {
    return <Notice title="This sign-in link is incomplete" text="Start sign-in again from GFC desktop." />;
  }
  if (status === 'loading') {
    return <Notice title="Checking your account" />;
  }
  if (status !== 'signed_in') {
    return (
      <ClerkAuthLayout
        title="Sign in to GFC desktop"
        description="Sign in here, then return to the desktop app."
        allowSignUp={false}
        mode="sign_in"
        isBusy={false}
        routingInProgress={false}
        verificationInProgress={false}
        redirectUrl={`${location.pathname}${location.search}`}
        error={null}
        onSelectMode={() => undefined}
        onRestart={() => undefined}
      />
    );
  }

  return <ContinueToDesktop request={request} />;
};

export default DesktopSignInPage;
