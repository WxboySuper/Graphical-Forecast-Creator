/** Friendly gate states shown before the recap opens: sign-in, loading, empty, and error. */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Cloud } from 'lucide-react';
import ShiftWordmark from './ShiftWordmark';

interface YearRecapGateProps {
  eyebrow: string;
  title: string;
  body: string;
  children?: ReactNode;
  busy?: boolean;
}

/** Shared cream-paper gate that keeps the Cloud mark and SHIFT theme without the recap. */
const YearRecapGate: React.FC<YearRecapGateProps> = ({ eyebrow, title, body, children, busy }) => (
  <div className="yif yif-gate" data-testid="yif-gate">
    <section className="yif-gate__card" aria-labelledby="yif-gate-title" aria-busy={busy ? 'true' : undefined}>
      <div className="yif-gate__brand">
        <span className="yif__brand-mark">
          <Cloud className="yif__brand-cloud" size={19} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <span className="yif__brand-name">Year in Forecasting</span>
      </div>
      <ShiftWordmark className="yif-gate__mark" />
      <p className="yif-eyebrow">{eyebrow}</p>
      <h1 id="yif-gate-title" className="yif-gate__title">
        {title}
      </h1>
      <p className="yif-gate__body">{body}</p>
      {children ? <div className="yif-gate__actions">{children}</div> : null}
    </section>
  </div>
);

/** Signed-out prompt. Recap data and controls never mount until an account is signed in. */
export const SignedOutPrompt: React.FC = () => (
  <YearRecapGate
    eyebrow="Your recap is waiting"
    title="Sign in to see your forecast year"
    body="Year in Forecasting builds your recap from the forecasts saved to your account. Sign in and we will bring it all together."
  >
    <Link className="yif-btn yif-btn--primary" to="/account">
      Sign in
    </Link>
    <Link className="yif-btn yif-btn--ghost" to="/">
      Back to home
    </Link>
  </YearRecapGate>
);

/** Shown while the account recap data resolves. */
export const RecapLoadingPrompt: React.FC = () => (
  <YearRecapGate
    eyebrow="Loading your year"
    title="Putting your recap together"
    body="This only takes a moment. We are checking the forecasts saved to your account."
    busy
  />
);

/** Shown when the account has no forecasts recorded for the recap. */
export const RecapEmptyPrompt: React.FC = () => (
  <YearRecapGate
    eyebrow="Nothing to recap yet"
    title="Your first forecast starts the story"
    body="Once you have saved some forecasts this year, come back here to see your recap."
  >
    <Link className="yif-btn yif-btn--primary" to="/forecast">
      Start forecasting
    </Link>
    <Link className="yif-btn yif-btn--ghost" to="/">
      Back to home
    </Link>
  </YearRecapGate>
);

/** Shown when the account recap data cannot be read. */
export const RecapErrorPrompt: React.FC = () => (
  <YearRecapGate
    eyebrow="Recap unavailable"
    title="We could not load your forecast year"
    body="Your saved forecasts are still in your account. Go back and try again in a moment."
  >
    <Link className="yif-btn yif-btn--primary" to="/">
      Back to home
    </Link>
  </YearRecapGate>
);

/** Shown when the account session cannot be checked, with a retry instead of a sign-in loop. */
export const AuthErrorPrompt: React.FC = () => (
  <YearRecapGate
    eyebrow="Account check failed"
    title="We could not check your account"
    body="The recap needs a quick account check before it opens. Try again, or come back in a moment."
  >
    <button type="button" className="yif-btn yif-btn--primary" onClick={() => window.location.reload()}>
      Try again
    </button>
    <Link className="yif-btn yif-btn--ghost" to="/">
      Back to home
    </Link>
  </YearRecapGate>
);

/** Shown when this build has no hosted sign-in path, so a sign-in link would be a dead end. */
export const AuthDisabledPrompt: React.FC = () => (
  <YearRecapGate
    eyebrow="Accounts are off"
    title="Sign-in is not available in this build"
    body="The recap opens for signed-in accounts. This build runs without hosted sign-in, so open a forecast instead."
  >
    <Link className="yif-btn yif-btn--primary" to="/forecast">
      Open forecast
    </Link>
    <Link className="yif-btn yif-btn--ghost" to="/">
      Back to home
    </Link>
  </YearRecapGate>
);
