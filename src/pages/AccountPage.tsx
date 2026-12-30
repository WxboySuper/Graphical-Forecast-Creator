/**
 * Account settings and subscription surface.
 *
 * The page renders identity, profile/settings, entitlement, billing, and
 * account-deletion sections from provider state. It delegates mutations to
 * auth and billing hooks so the page remains a route-level composition layer.
 */
import { SESSION_REJECTED_ERROR } from '../lib/betaApi';
import React, { useMemo } from "react";
import { Link } from "react-router";
import {
  CircleUserRound,
  Cloud,
  Crown,
  LoaderCircle,
  Mail,
  Palette,
} from "lucide-react";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Input } from "../components/ui/input";
import { useAuth } from "../auth/AuthProvider";
import BetaAccountLoading from "../components/Beta/BetaAccountLoading";
import BetaAuthCard from "../components/Beta/BetaAuthCard";
import { isDesktopApp } from "../desktop/desktopBridge";
import { useEntitlement } from "../billing/EntitlementProvider";
import { flag } from "../config/flags";
import {
  getProviderLabel,
  getSyncStatusMeta,
} from "./accountPageUtils";
import { AccountDashboardHeader, AccountMetrics } from "./AccountDashboard";
import { MARKETING_PRICING_URL } from "../config/marketingLinks";
import "./AccountPage.css";
import { MigrationNotice } from "./MigrationNotice";

import {
  useSignedOutAccountAuth,
  type AuthMode,
} from "./useSignedOutAccountAuth";
import { useSignedInAccountSettings } from "./useSignedInAccountSettings";

/** Renders the save button label while optionally showing a loading spinner. */
const renderSaveDefaultsButtonLabel = (
  savingDefaults: boolean,
): React.ReactNode => (
  <>
    {savingDefaults ? (
      <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
    ) : null}
    Save Changes
  </>
);

/** Decorative background accents shared by the account hero. */
const AccountHeroBackdrop: React.FC = () => (
  <>
    <div className="pointer-events-none absolute -top-20 -right-20 h-56 w-56 rounded-full bg-primary/10 blur-3xl" />
    <div className="pointer-events-none absolute -bottom-12 -left-12 h-40 w-40 rounded-full bg-primary/8 blur-2xl" />
  </>
);

/** Main content stack inside the account hero shell. */
const AccountHeroContent: React.FC<{
  description: string;
  children?: React.ReactNode;
}> = ({ description, children }) => (
  <div className="account-hero-content">
    <div className="account-hero-copy">
      <div className="account-pill">
        <CircleUserRound className="h-4 w-4" />
        Account
      </div>
      <div className="account-hero-text">
        <h1>Account</h1>
        <p>{description}</p>
      </div>
      {children}
    </div>
  </div>
);

/** Shared hero used for signed-in, signed-out, and local-only account states. */
const AccountHero: React.FC<{
  description: string;
  children?: React.ReactNode;
}> = ({ description, children }) => (
  <section className="account-hero">
    <AccountHeroBackdrop />
    <AccountHeroContent description={description}>
      {children}
    </AccountHeroContent>
  </section>
);

/** Editable byline section for the signed-in account card. */
const DiscussionDefaultsSection: React.FC<{
  defaultForecasterName: string;
  setDefaultForecasterName: React.Dispatch<React.SetStateAction<string>>;
}> = ({ defaultForecasterName, setDefaultForecasterName }) => (
  <div className="account-subsection-card">
    <div className="account-subsection-header">
      <h2>Discussion defaults</h2>
      <p>
        Set the name that should prefill the forecaster field when you write a
        discussion.
      </p>
    </div>

    <div className="account-field-group">
      <label
        htmlFor="default-forecaster-name"
        className="text-sm font-medium text-foreground"
      >
        Default forecaster name
      </label>
      <Input
        id="default-forecaster-name"
        type="text"
        value={defaultForecasterName}
        onChange={(e) => setDefaultForecasterName(e.target.value)}
        placeholder="Your name or preferred byline"
        maxLength={100}
      />
    </div>
  </div>
);

/** Opt-in disclosure for the metadata-only workflow awareness feature. */
const WorkflowAwarenessSection: React.FC<{
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
}> = ({ enabled, onEnabledChange }) => (
  <div className="account-subsection-card">
    <div className="account-subsection-header">
      <h2>Workflow awareness</h2>
      <p>
        Share only cycle IDs, workflow status, dates, and version relationships to help Home surface unfinished work.
        Forecast maps, geometry, discussions, package content, and map views never upload here.
      </p>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      className="account-button-row"
      onClick={() => onEnabledChange(!enabled)}
    >
      <Badge variant={enabled ? "success" : "outline"}>{enabled ? "Enabled" : "Disabled"}</Badge>
      <span className="text-sm text-muted-foreground">{enabled ? "Disable and delete shared awareness metadata" : "Enable metadata-only awareness sync"}</span>
    </button>
  </div>
);

/** Local-only entry to the reusable product library; absent from every hosted build. */
const CustomProductsCard: React.FC = () => {
  const { premiumActive } = useEntitlement();
  if (!flag('customProducts') || !premiumActive) return null;

  return (
    <Card>
      <CardHeader className="account-section-header">
        <CardTitle className="flex items-center gap-2 text-2xl">
          <Palette className="h-6 w-6" />
          Reusable custom products
        </CardTitle>
        <CardDescription>Build ordered category templates and snapshot them into future forecasts.</CardDescription>
      </CardHeader>
      <CardContent className="account-section-content">
        <Button asChild><Link to="/custom-products">Manage Custom Products</Link></Button>
      </CardContent>
    </Card>
  );
};

/** Signed-in account experience focused on identity, defaults, and session control. */
const SignedInAccountView: React.FC = () => {
  const {
    user,
    settingsSyncStatus,
    defaultForecasterName,
    setDefaultForecasterName,
    awarenessEnabled,
    setAwarenessEnabled,
    savingDefaults,
    saveMessage,
    handleSaveDefaultsClick,
    handleOpenForecastClick,
    handleSignOutClick,
    migrationWarning,
  } = useSignedInAccountSettings();

  const providerLabels = useMemo(
    () =>
      (user?.providerData ?? [])
        .map((provider) => getProviderLabel(provider.providerId))
        .filter(Boolean),
    [user],
  );
  const statusMeta = getSyncStatusMeta(settingsSyncStatus);

  return (
    <div className="account-dash">
      <AccountDashboardHeader
        name={user?.displayName || defaultForecasterName}
        email={user?.email ?? "Unavailable"}
        providerLabels={providerLabels}
        statusMeta={statusMeta}
        onOpenForecast={handleOpenForecastClick}
        onSignOut={handleSignOutClick}
      />

      {migrationWarning ? (
        <MigrationNotice message={migrationWarning} userId={user?.uid ?? 'unknown'} />
      ) : null}

      <AccountMetrics>
        <Card className="account-surface-card">
          <CardHeader className="account-section-header">
            <CardTitle className="text-xl">Preferences</CardTitle>
          </CardHeader>
          <CardContent className="account-section-content">
            <DiscussionDefaultsSection
              defaultForecasterName={defaultForecasterName}
              setDefaultForecasterName={setDefaultForecasterName}
            />
            <div className="account-action-group">
              <Button onClick={handleSaveDefaultsClick} disabled={savingDefaults}>
                {renderSaveDefaultsButtonLabel(savingDefaults)}
              </Button>
              {saveMessage ? <p className="account-inline-message">{saveMessage}</p> : null}
            </div>
            <WorkflowAwarenessSection
              enabled={awarenessEnabled}
              onEnabledChange={setAwarenessEnabled}
            />
          </CardContent>
        </Card>
        <CustomProductsCard />
      </AccountMetrics>
    </div>
  );
};

/** Shared sign-in header for the signed-out account flow. */
const SignInCardHeader: React.FC = () => (
  <CardHeader className="account-section-header">
    <CardTitle className="text-2xl">Sign in or create an account</CardTitle>
    <CardDescription>
      Keep your profile and app defaults ready across devices. Signing in is
      optional, and core forecasting stays free.
    </CardDescription>
  </CardHeader>
);

/** Email and password form used for both sign-in and account creation. */
const EmailAuthForm: React.FC<{
  mode: AuthMode;
  email: string;
  password: string;
  confirmPassword: string;
  isBusy: boolean;
  formError: string | null;
  authError: string | null;
  onModeChange: (mode: AuthMode) => void;
  onEmailChange: (email: string) => void;
  onPasswordChange: (password: string) => void;
  onConfirmPasswordChange: (password: string) => void;
  onEmailSubmit: (e: React.FormEvent<HTMLFormElement>) => Promise<void>;
}> = ({
  mode,
  email,
  password,
  confirmPassword,
  isBusy,
  formError,
  authError,
  onModeChange,
  onEmailChange,
  onPasswordChange,
  onConfirmPasswordChange,
  onEmailSubmit,
}) => (
  <div className="account-email-form">
    <div className="account-divider-label">
      <div className="h-px flex-1 bg-border" />
      <span>Email / Password</span>
      <div className="h-px flex-1 bg-border" />
    </div>

    <div className="account-mode-toggle">
      <Button
        variant={mode === "sign_in" ? "default" : "outline"}
        onClick={() => onModeChange("sign_in")}
        disabled={isBusy}
      >
        Sign In
      </Button>
      <Button
        variant={mode === "sign_up" ? "default" : "outline"}
        onClick={() => onModeChange("sign_up")}
        disabled={isBusy}
      >
        Create Account
      </Button>
    </div>

    <form className="account-form-fields" onSubmit={onEmailSubmit}>
      <div className="account-field-group">
        <label
          htmlFor="account-email"
          className="text-sm font-medium text-foreground"
        >
          Email
        </label>
        <Input
          id="account-email"
          type="email"
          value={email}
          onChange={(e) => onEmailChange(e.target.value)}
          autoComplete="email"
          required
        />
      </div>

      <div className="account-field-group">
        <label
          htmlFor="account-password"
          className="text-sm font-medium text-foreground"
        >
          Password
        </label>
        <Input
          id="account-password"
          type="password"
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
          autoComplete={
            mode === "sign_in" ? "current-password" : "new-password"
          }
          minLength={6}
          required
        />
      </div>

      {mode === "sign_up" ? (
        <div className="account-field-group">
          <label
            htmlFor="account-confirm-password"
            className="text-sm font-medium text-foreground"
          >
            Confirm Password
          </label>
          <Input
            id="account-confirm-password"
            type="password"
            value={confirmPassword}
            onChange={(e) => onConfirmPasswordChange(e.target.value)}
            autoComplete="new-password"
            minLength={6}
            required
          />
        </div>
      ) : null}

      {formError || authError ? (
        <div className="account-error-box">{formError ?? authError}</div>
      ) : null}

      <Button type="submit" disabled={isBusy}>
        {isBusy ? (
          <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <Mail className="mr-2 h-4 w-4" />
        )}
        {mode === "sign_in" ? "Sign In with Email" : "Create Account"}
      </Button>
    </form>
  </div>
);

/** Primary signed-out auth card. */
const SignInPrimaryCard: React.FC<{
  isBusy: boolean;
  mode: AuthMode;
  email: string;
  password: string;
  confirmPassword: string;
  formError: string | null;
  authError: string | null;
  onGoogleSignIn: () => void;
  onModeChange: (mode: AuthMode) => void;
  onEmailChange: (email: string) => void;
  onPasswordChange: (password: string) => void;
  onConfirmPasswordChange: (password: string) => void;
  onEmailSubmit: (e: React.FormEvent<HTMLFormElement>) => Promise<void>;
}> = ({
  isBusy,
  mode,
  email,
  password,
  confirmPassword,
  formError,
  authError,
  onGoogleSignIn,
  onModeChange,
  onEmailChange,
  onPasswordChange,
  onConfirmPasswordChange,
  onEmailSubmit,
}) => (
  <Card className="account-surface-card">
    <SignInCardHeader />
    <CardContent className="account-section-content">
      <Button
        variant="outline"
        className="w-full justify-center"
        onClick={onGoogleSignIn}
        disabled={isBusy}
      >
        <Cloud className="mr-2 h-4 w-4" />
        Continue with Google
      </Button>

      <EmailAuthForm
        mode={mode}
        email={email}
        password={password}
        confirmPassword={confirmPassword}
        isBusy={isBusy}
        formError={formError}
        authError={authError}
        onModeChange={onModeChange}
        onEmailChange={onEmailChange}
        onPasswordChange={onPasswordChange}
        onConfirmPasswordChange={onConfirmPasswordChange}
        onEmailSubmit={onEmailSubmit}
      />
    </CardContent>
  </Card>
);

/** Single supporting card for signed-out users so the page stays helpful without turning into marketing clutter. */
const SignedOutSupportCard: React.FC = () => (
  <Card className="account-surface-card account-support-card">
    <CardHeader className="account-section-header">
      <CardTitle className="text-2xl">Why keep an account</CardTitle>
      <CardDescription>
        Use hosted identity and saved defaults without changing the local-first
        workflow.
      </CardDescription>
    </CardHeader>
    <CardContent className="account-section-content">
      <ul className="account-support-list">
        <li>Keep your map and app preferences ready across devices.</li>
        <li>Store the forecaster name you want prefilled in discussions.</li>
        <li>
          Use the same account on different machines without changing the local
          workflow.
        </li>
        <li>
          Upgrade later for hosted premium storage without changing what stays
          free.
        </li>
      </ul>
      <p className="account-support-copy">
        Forecasting, discussions, exports, verification, and local history
        remain available with or without an account.
      </p>
      <Button asChild variant="outline" className="w-full">
        <a href={MARKETING_PRICING_URL}>
          <Crown className="mr-2 h-4 w-4" />
          View Pricing
        </a>
      </Button>
    </CardContent>
  </Card>
);

/** Shared local-only card body used when hosted accounts are disabled. */
const LocalOnlyCard: React.FC = () => (
  <Card className="account-surface-card">
    <CardHeader className="account-section-header">
      <CardTitle className="text-2xl">Local-only mode</CardTitle>
      <CardDescription>
        Hosted accounts are turned off here, but the full local forecasting
        workflow is still ready to go.
      </CardDescription>
    </CardHeader>
    <CardContent className="account-local-only-content">
      <p className="account-support-copy">
        Forecast drawing, discussions, verification, imports, exports, and local
        history keep working exactly as expected.
      </p>
      <Button asChild variant="outline">
        <Link to="/">Back to Home</Link>
      </Button>
    </CardContent>
  </Card>
);

/** Signed-out account experience focused on a clean auth flow plus one concise reassurance card. */
const SignedOutAccountView: React.FC = () => {
  const {
    mode,
    email,
    password,
    confirmPassword,
    isBusy,
    formError,
    authError,
    setMode,
    setEmail,
    setPassword,
    setConfirmPassword,
    handleEmailSubmit,
    handleGoogleSignInClick,
  } = useSignedOutAccountAuth();

  const signInCard = (
    <SignInPrimaryCard
      isBusy={isBusy}
      mode={mode}
      email={email}
      password={password}
      confirmPassword={confirmPassword}
      formError={formError}
      authError={authError}
      onGoogleSignIn={handleGoogleSignInClick}
      onModeChange={setMode}
      onEmailChange={setEmail}
      onPasswordChange={setPassword}
      onConfirmPasswordChange={setConfirmPassword}
      onEmailSubmit={handleEmailSubmit}
    />
  );

  // The desktop app shows only the sign-in panel, centred, with no marketing hero or support card.
  if (isDesktopApp()) return <DesktopSignInPanel>{signInCard}</DesktopSignInPanel>;

  return (
    <div className="account-page-stack">
      <AccountHero description="Sign in to keep your profile and defaults ready across devices. Core forecasting stays free with or without an account." />

      <div className="account-signed-out-grid">
        <div>{signInCard}</div>
        <SignedOutSupportCard />
      </div>
    </div>
  );
};

/** Compact, centred frame for a sign-in panel in the desktop app. */
const DesktopSignInPanel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="gfc-auth-compact mx-auto w-full max-w-sm pt-2" data-testid="desktop-sign-in-panel">
    {children}
  </div>
);

/** Local-only fallback for deployments where hosted accounts are intentionally disabled. */
const DisabledStateView: React.FC = () => (
  <div className="account-page-stack">
    <AccountHero description="This deployment is running in local-only mode. You can still use every core GFC workflow without signing in." />
    <LocalOnlyCard />
  </div>
);

/** Production-facing account page for hosted sign-in, synced defaults, and local-only fallback. */
const AccountPage: React.FC = () => {
  const { authProvider, error, hostedAuthEnabled, signOutUser, status } = useAuth();
  const accountView = resolveAccountView(authProvider, hostedAuthEnabled, status);

  return (
    <div className="h-full overflow-auto bg-gradient-to-br from-background via-background to-muted/20">
      <div className="mx-auto max-w-7xl px-6 py-8 md:px-8 md:py-10">
        {accountView === 'disabled' ? <DisabledStateView /> : null}
        {accountView === 'signed-in' ? <SignedInAccountView /> : null}
        {accountView === 'clerk-signed-out' ? <BetaSignInCard /> : null}
        {accountView === 'clerk-loading' ? <BetaAccountLoading /> : null}
        {accountView === 'clerk-error' ? <BetaAccountError error={error} onSignInAgain={() => { signOutUser().catch(() => undefined); }} /> : null}
        {accountView === 'legacy-signed-out' ? <SignedOutAccountView /> : null}
      </div>
    </div>
  );
};

type AccountView = 'disabled' | 'signed-in' | 'clerk-signed-out' | 'clerk-loading' | 'clerk-error' | 'legacy-signed-out' | 'empty';

const resolveAccountView = (
  authProvider: ReturnType<typeof useAuth>['authProvider'],
  hostedAuthEnabled: boolean,
  status: ReturnType<typeof useAuth>['status'],
): AccountView => {
  if (!hostedAuthEnabled) return 'disabled';
  if (status === 'signed_in') return 'signed-in';
  if (authProvider === 'clerk') {
    if (status === 'signed_out') return 'clerk-signed-out';
    if (status === 'loading') return 'clerk-loading';
    if (status === 'error') return 'clerk-error';
    return 'empty';
  }
  return 'legacy-signed-out';
};

const BetaSignInCard = () => {
  const card = <BetaAuthCard title="Sign in to GFC" description="One account for your settings, your plan, and Premium cloud saves." allowSignUp />;
  return isDesktopApp() ? <DesktopSignInPanel>{card}</DesktopSignInPanel> : card;
};

const BetaAccountError = ({ error, onSignInAgain }: { error: string | null; onSignInAgain: () => void }) => (
  <>
    {/* The sign-in layout needs the page width, so it sits below the error instead of inside it. */}
    <div className="mx-auto max-w-xl rounded-xl border border-destructive/40 bg-card p-6 text-center">
      <p role="alert" className="text-destructive">
        {error ?? 'Unable to load your beta account. Refresh the page and try again.'}
      </p>
      {error === SESSION_REJECTED_ERROR ? <Button className="mt-4" onClick={onSignInAgain}>Sign in again</Button> : null}
    </div>
    <BetaSignInCard />
  </>
);

export default AccountPage;
export { AccountPage };
