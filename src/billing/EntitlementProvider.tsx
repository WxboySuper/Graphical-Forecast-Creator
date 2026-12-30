/**
 * Resolves the user's effective billing entitlement from local feature configuration,
 * authenticated account state, and the Stripe-backed Firestore document. The provider
 * exposes normalized status to the UI and owns snapshot cleanup; presentation components
 * should consume this context instead of reading billing documents directly.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, Timestamp, db, requireDb } from '../auth/firebaseDataAdapter';
import { fetchBetaApi, isBetaSessionInitializing } from '../auth/clerkAuthBackend';
import { getSelectedAuthBackend } from '../auth/authBackendSelection';
import { useAuth } from '../auth/AuthProvider';
import { readLocalTestAccount } from '../lib/localTestAccount';

export type EntitlementStatus = 'disabled' | 'loading' | 'free' | 'premium' | 'error';
export type PlanInterval = 'monthly' | 'annual' | null;
type EffectiveSource = 'stripe' | 'beta_override' | 'none';

const readPeriodEndDate = (value: unknown): Date | null => {
  if (typeof value === 'string' || typeof value === 'number') return new Date(value);
  return null;
};

const readPeriodEndTimestamp = (value: unknown): Date | null => {
  if (typeof value !== 'object' || value === null) return null;
  if (!('seconds' in value)) return null;
  if (typeof value.seconds !== 'number') return null;
  const nanos = readPeriodEndNanoseconds(value);
  return new Date(value.seconds * 1000 + Math.trunc(nanos / 1_000_000));
};

const readPeriodEndNanoseconds = (value: object): number => {
  if (!('nanoseconds' in value)) return 0;
  return typeof value.nanoseconds === 'number' ? value.nanoseconds : 0;
};

const normalizeBetaPeriodEnd = (value: unknown): Date | null => {
  // Entitlements are normalized twice on the Clerk path, so an already-parsed Date must pass through.
  const date = value instanceof Date ? value : readPeriodEndDate(value) ?? readPeriodEndTimestamp(value);
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

const hasInvalidBetaPeriodEnd = (value: unknown): boolean => value !== null && value !== undefined && normalizeBetaPeriodEnd(value) === null;

export type TrialChoice = 'no_card' | 'with_card';

interface BillingConfig {
  premiumTrialEnabled: boolean;
  billingEnabled: boolean;
  checkoutEnabled: boolean;
  annualPromoActive: boolean;
  monthlyDisplayPrice: string;
  annualDisplayPrice: string;
}

interface UserEntitlementDocument {
  trialEnd?: Date | null;
  uid: string;
  premiumActive: boolean;
  effectiveSource: EffectiveSource;
  planInterval: PlanInterval;
  billingStatus: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: Timestamp | null;
  betaOverrideActive: boolean;
  updatedAt?: Timestamp | null;
}

interface EntitlementContextValue {
  premiumTrialEnabled: boolean;
  trialEnd: Date | null;
  trialReminderKey: string | null;
  entitlementStatus: EntitlementStatus;
  premiumActive: boolean;
  planInterval: PlanInterval;
  billingStatus: string;
  effectiveSource: EffectiveSource;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: Date | null;
  stripeCustomerId: string | null;
  /** True once a subscription has existed on this account (Stripe subscription id on record). */
  hasSubscriptionHistory: boolean;
  betaOverrideActive: boolean;
  checkoutEnabled: boolean;
  billingEnabled: boolean;
  annualPromoActive: boolean;
  monthlyDisplayPrice: string;
  annualDisplayPrice: string;
  error: string | null;
  openCheckout: (plan: 'monthly' | 'annual', trial?: TrialChoice) => Promise<void>;
  openBillingPortal: (trialCard?: boolean) => Promise<void>;
}

const DEFAULT_BILLING_CONFIG: BillingConfig = {
  premiumTrialEnabled: false,
  billingEnabled: false,
  checkoutEnabled: false,
  annualPromoActive: false,
  monthlyDisplayPrice: '$3/month',
  annualDisplayPrice: '$30/year',
};

const DEFAULT_ENTITLEMENT: UserEntitlementDocument = {
  uid: '',
  premiumActive: false,
  effectiveSource: 'none',
  planInterval: null,
  billingStatus: 'inactive',
  stripeCustomerId: null,
  stripeSubscriptionId: null,
  cancelAtPeriodEnd: false,
  currentPeriodEnd: null,
  betaOverrideActive: false,
};

const EntitlementContext = createContext<EntitlementContextValue | null>(null);
const VALID_EFFECTIVE_SOURCES: EffectiveSource[] = ['stripe', 'beta_override', 'none'];

interface EntitlementListenerState {
  entitlement: UserEntitlementDocument;
  status: EntitlementStatus;
  error: string | null;
}

/** Returns the auth header needed for server-side billing endpoints. */
const createAuthHeaders = async (getToken: () => Promise<string>): Promise<Record<string, string>> => ({
  Authorization: `Bearer ${await getToken()}`,
  'Content-Type': 'application/json',
});

/** Reads the billing service config and falls back safely when the hosted service is unavailable. */
const fetchBillingConfig = async (): Promise<BillingConfig> => {
  try {
    const response = await fetch('/api/billing/config');
    if (!response.ok) {
      return DEFAULT_BILLING_CONFIG;
    }

    const data = await response.json();
    return {
      billingEnabled: Boolean(data.billingEnabled),
      premiumTrialEnabled: data.premiumTrialEnabled === true,
      checkoutEnabled: Boolean(data.checkoutEnabled),
      annualPromoActive: Boolean(data.annualPromoActive),
      monthlyDisplayPrice: typeof data.monthlyDisplayPrice === 'string' ? data.monthlyDisplayPrice : DEFAULT_BILLING_CONFIG.monthlyDisplayPrice,
      annualDisplayPrice: typeof data.annualDisplayPrice === 'string' ? data.annualDisplayPrice : DEFAULT_BILLING_CONFIG.annualDisplayPrice,
    };
  } catch {
    return DEFAULT_BILLING_CONFIG;
  }
};

/** Loads the billing config once on mount and keeps the provider code flatter. */
const useBillingConfigState = (): BillingConfig => {
  const [billingConfig, setBillingConfig] = useState<BillingConfig>(DEFAULT_BILLING_CONFIG);

  useEffect(() => {
    fetchBillingConfig().then(setBillingConfig);
  }, []);

  return billingConfig;
};

/** Validates a Firestore entitlement doc before the UI trusts it. */
const normalizeEffectiveSource = (value: unknown): EffectiveSource =>
  VALID_EFFECTIVE_SOURCES.includes(value as EffectiveSource) ? (value as EffectiveSource) : 'none';

/** Validates a Firestore entitlement doc before the UI trusts it. */
const normalizePlanInterval = (value: unknown): PlanInterval => {
  if (value === 'monthly' || value === 'annual') {
    return value;
  }

  return null;
};

/** Validates a Firestore entitlement doc before the UI trusts it. */
const normalizeNullableString = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Validates a Firestore entitlement doc before the UI trusts it. */
const readEntitlementDocument = (value: Partial<UserEntitlementDocument> | undefined): UserEntitlementDocument => {
  if (!value) {
    return DEFAULT_ENTITLEMENT;
  }

  const betaOverrideActive = Boolean(value.betaOverrideActive);
  const effectiveSource = normalizeEffectiveSource(value.effectiveSource);

  return {
    uid: normalizeNullableString(value.uid) ?? '',
    premiumActive: Boolean(value.premiumActive) || betaOverrideActive,
    effectiveSource: betaOverrideActive ? 'beta_override' : effectiveSource,
    planInterval: normalizePlanInterval(value.planInterval),
    billingStatus: normalizeNullableString(value.billingStatus) ?? 'inactive',
    stripeCustomerId: normalizeNullableString(value.stripeCustomerId),
    stripeSubscriptionId: normalizeNullableString(value.stripeSubscriptionId),
    cancelAtPeriodEnd: Boolean(value.cancelAtPeriodEnd),
    currentPeriodEnd: value.currentPeriodEnd ?? null,
    trialEnd: normalizeBetaPeriodEnd(value.trialEnd),
    betaOverrideActive,
    updatedAt: value.updatedAt ?? null,
  };
};

/** Redirects the browser to a server-issued Stripe flow URL. */
const redirectToBillingUrl = (url: string) => {
  const parsed = new URL(url, window.location.origin);
  const allowedHosts = new Set(['checkout.stripe.com', 'billing.stripe.com']);
  if (parsed.protocol !== 'https:' || !allowedHosts.has(parsed.hostname)) {
    throw new Error('Billing returned an invalid redirect URL.');
  }
  window.location.assign(url);
};

/** Applies the disabled hosted-auth fallback into entitlement state. */
const applyDisabledEntitlementState = (
  setEntitlement: React.Dispatch<React.SetStateAction<UserEntitlementDocument>>,
  setEntitlementStatus: React.Dispatch<React.SetStateAction<EntitlementStatus>>,
  setError: React.Dispatch<React.SetStateAction<string | null>>
) => {
  setEntitlement(DEFAULT_ENTITLEMENT);
  setEntitlementStatus('disabled');
  setError(null);
};

/** Applies the signed-out hosted-auth fallback into entitlement state. */
const applySignedOutEntitlementState = (
  setEntitlement: React.Dispatch<React.SetStateAction<UserEntitlementDocument>>,
  setEntitlementStatus: React.Dispatch<React.SetStateAction<EntitlementStatus>>,
  setError: React.Dispatch<React.SetStateAction<string | null>>
) => {
  setEntitlement(DEFAULT_ENTITLEMENT);
  setEntitlementStatus('free');
  setError(null);
};

/** Converts a successful entitlement snapshot into provider state. */
const createEntitlementListenerState = (
  snapshotData: Partial<UserEntitlementDocument> | undefined,
  userId: string
): EntitlementListenerState => {
  const documentUid = normalizeNullableString(snapshotData?.uid);
  // Current writers always include uid, but older documents may predate it. Only a uid that is present
  // and belongs to someone else is invalid; keep the signed-in user free rather than trusting its flags.
  if (documentUid && documentUid !== userId) {
    return {
      entitlement: DEFAULT_ENTITLEMENT,
      status: 'free',
      error: null,
    };
  }

  const entitlement = readEntitlementDocument(snapshotData);
  return {
    entitlement,
    status: entitlement.premiumActive ? 'premium' : 'free',
    error: null,
  };
};

/** Keeps a missing entitlement record on the safe free tier while making the missing record observable. */
const createMissingEntitlementState = (): EntitlementListenerState => ({
  entitlement: DEFAULT_ENTITLEMENT,
  status: 'free',
  error: null,
});

/** Starts the Firestore listener that mirrors hosted entitlement state into the client. */
const subscribeToEntitlements = (
  userId: string,
  handlers: {
    setEntitlement: React.Dispatch<React.SetStateAction<UserEntitlementDocument>>;
    setEntitlementStatus: React.Dispatch<React.SetStateAction<EntitlementStatus>>;
    setError: React.Dispatch<React.SetStateAction<string | null>>;
  }
) => {
  const entitlementRef = doc(requireDb(), 'userEntitlements', userId);

  return onSnapshot(
    entitlementRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        console.warn('No entitlement record was found for this signed-in account; using the free tier.');
        const missingState = createMissingEntitlementState();
        handlers.setEntitlement(missingState.entitlement);
        handlers.setEntitlementStatus(missingState.status);
        handlers.setError(missingState.error);
        return;
      }

      const nextState = createEntitlementListenerState(
        snapshot.data() as Partial<UserEntitlementDocument> | undefined,
        userId
      );
      handlers.setEntitlement(nextState.entitlement);
      handlers.setEntitlementStatus(nextState.status);
      handlers.setError(nextState.error);
    },
    (nextError) => {
      handlers.setEntitlement(DEFAULT_ENTITLEMENT);
      handlers.setEntitlementStatus('error');
      handlers.setError(nextError.message);
    }
  );
};

/** True when the provider should operate in hosted mode for the current render. */
const isHostedEntitlementMode = (hostedAuthEnabled: boolean): boolean => Boolean(hostedAuthEnabled && (db || getSelectedAuthBackend() === 'clerk'));

/** Applies the loading state used while auth is still resolving. */
const applyLoadingEntitlementState = (
  setEntitlementStatus: React.Dispatch<React.SetStateAction<EntitlementStatus>>
) => {
  setEntitlementStatus('loading');
};

/** Returns true when auth is currently signed out from the hosted entitlement perspective. */
const isSignedOutEntitlementState = (status: ReturnType<typeof useAuth>['status'], user: ReturnType<typeof useAuth>['user']) =>
  status !== 'signed_in' || !user;

type EntitlementEffectHandlers = {
  setEntitlement: React.Dispatch<React.SetStateAction<UserEntitlementDocument>>;
  setEntitlementStatus: React.Dispatch<React.SetStateAction<EntitlementStatus>>;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
};

/** Starts the signed-in entitlement subscription and returns its cleanup callback. */
const startSignedInEntitlementSubscription = (
  userId: string,
  handlers: EntitlementEffectHandlers
) => {
  handlers.setEntitlementStatus('loading');
  return subscribeToEntitlements(userId, handlers);
};

const BETA_ENTITLEMENT_REFRESH_MS = 30_000;

const startBetaEntitlementSubscription = (
  userId: string,
  handlers: EntitlementEffectHandlers
) => {
  let active = true;
  let loaded = false;
  let attempts = 0;
  let retryTimer: number | undefined;
  handlers.setEntitlementStatus('loading');

  const loadEntitlement = async (): Promise<void> => {
    try {
      const state = await fetchBetaEntitlementState(userId);
      if (!active) return;
      loaded = true;
      applyBetaEntitlementState(state, handlers);
    } catch (nextError) {
      // A failed background refresh keeps the last known entitlement instead of flipping to an error.
      if (!active || loaded) return;
      const message = nextError instanceof Error ? nextError.message : 'Unable to load account billing status.';
      if (scheduleEntitlementRetry(message, attempts, () => {
        attempts += 1;
        retryTimer = window.setTimeout(() => { void loadEntitlement(); }, 250);
      })) return;
      applyEntitlementFailure(message, handlers);
    }
  };

  const stopRefreshing = startVisibleRefresh(() => { if (loaded) void loadEntitlement(); });

  void loadEntitlement();
  return () => {
    active = false;
    if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    stopRefreshing();
  };
};

/** Billing changes land through a webhook, so refresh after checkout, portal changes, or another tab. */
const startVisibleRefresh = (refresh: () => void): (() => void) => {
  const refreshWhenVisible = (): void => {
    if (document.visibilityState === 'visible') refresh();
  };
  const timer = window.setInterval(refreshWhenVisible, BETA_ENTITLEMENT_REFRESH_MS);
  window.addEventListener('focus', refreshWhenVisible);
  document.addEventListener('visibilitychange', refreshWhenVisible);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('focus', refreshWhenVisible);
    document.removeEventListener('visibilitychange', refreshWhenVisible);
  };
};

const fetchBetaEntitlementState = async (userId: string): Promise<EntitlementListenerState> => {
  const response = await fetchBetaApi('/api/user/entitlement');
  const body = await readBetaEntitlementBody(response);
  return normalizeBetaEntitlementState(body.entitlement, userId);
};

const normalizeBetaEntitlementState = (raw: Record<string, unknown> | null, userId: string): EntitlementListenerState => {
  const rawEnd = raw?.currentPeriodEnd;
  if (hasInvalidBetaPeriodEnd(rawEnd)) throw new Error('Account billing status contains an invalid renewal date.');
  const rawValues = { ...(raw ?? {}) };
  delete rawValues.currentPeriodEnd;
  const normalized = readEntitlementDocument(rawValues as Partial<UserEntitlementDocument>);
  const endDate = normalizeBetaPeriodEnd(rawEnd);
  if (endDate) normalized.currentPeriodEnd = Timestamp.fromDate(endDate);
  return createEntitlementListenerState(normalized, userId);
};

const readBetaEntitlementBody = async (response: Response): Promise<{ entitlement: Record<string, unknown> | null }> => {
  const body = await response.json().catch(() => null) as { error?: string; entitlement?: Record<string, unknown> | null } | null;
  if (!response.ok) throw new Error(body?.error || 'Unable to load account billing status.');
  return { entitlement: body?.entitlement ?? null };
};

const applyBetaEntitlementState = (state: EntitlementListenerState, handlers: EntitlementEffectHandlers): void => {
  handlers.setEntitlement(state.entitlement);
  handlers.setEntitlementStatus(state.status);
  handlers.setError(null);
};

const scheduleEntitlementRetry = (message: string, attempts: number, schedule: () => void): boolean => {
  if (!isBetaSessionInitializing(message) || attempts >= 4) return false;
  schedule();
  return true;
};

const applyEntitlementFailure = (message: string, handlers: EntitlementEffectHandlers): void => {
  handlers.setEntitlement(DEFAULT_ENTITLEMENT);
  handlers.setEntitlementStatus('error');
  handlers.setError(message);
};

/** Applies deterministic entitlement state for a local account fixture. */
const applyLocalTestEntitlementState = (
  tier: 'free' | 'premium',
  handlers: {
    setEntitlement: React.Dispatch<React.SetStateAction<UserEntitlementDocument>>;
    setEntitlementStatus: React.Dispatch<React.SetStateAction<EntitlementStatus>>;
    setError: React.Dispatch<React.SetStateAction<string | null>>;
  },
): void => {
  const premium = tier === 'premium';
  handlers.setEntitlement({
    ...DEFAULT_ENTITLEMENT,
    uid: `local-test-${tier}`,
    premiumActive: premium,
    effectiveSource: premium ? 'stripe' : 'none',
    planInterval: premium ? 'monthly' : null,
    billingStatus: premium ? 'active' : 'inactive',
  });
  handlers.setEntitlementStatus(premium ? 'premium' : 'free');
  handlers.setError(null);
};

/** Resolves the next entitlement effect outcome for the current auth snapshot. */
const resolveEntitlementEffect = (
  args: {
    hostedAuthEnabled: boolean;
    status: ReturnType<typeof useAuth>['status'];
    user: ReturnType<typeof useAuth>['user'];
  },
  handlers: EntitlementEffectHandlers
) => {
  const localTestAccount = readLocalTestAccount();
  if (localTestAccount) {
    applyLocalTestEntitlementState(localTestAccount, handlers);
    return null;
  }

  if (!isHostedEntitlementMode(args.hostedAuthEnabled)) {
    applyDisabledEntitlementState(handlers.setEntitlement, handlers.setEntitlementStatus, handlers.setError);
    return null;
  }

  if (args.status === 'loading') {
    applyLoadingEntitlementState(handlers.setEntitlementStatus);
    return null;
  }

  if (args.status === 'error' && args.user) {
    handlers.setEntitlement(DEFAULT_ENTITLEMENT);
    handlers.setEntitlementStatus('error');
    handlers.setError('Unable to verify your signed-in account. Try again.');
    return null;
  }

  if (isSignedOutEntitlementState(args.status, args.user)) {
    applySignedOutEntitlementState(handlers.setEntitlement, handlers.setEntitlementStatus, handlers.setError);
    return null;
  }

  if (!args.user) {
    return null;
  }

  if (getSelectedAuthBackend() === 'clerk') return startBetaEntitlementSubscription(args.user.uid, handlers);
  return startSignedInEntitlementSubscription(args.user.uid, handlers);
};

/** Converts provider state into the memoized entitlement context value. */
const createEntitlementContextValue = (args: {
  billingConfig: BillingConfig;
  entitlement: UserEntitlementDocument;
  entitlementStatus: EntitlementStatus;
  error: string | null;
  hostedAuthEnabled: boolean;
  openBillingPortal: (trialCard?: boolean) => Promise<void>;
  openCheckout: (plan: 'monthly' | 'annual', trial?: TrialChoice) => Promise<void>;
}): EntitlementContextValue => ({
  entitlementStatus: args.entitlementStatus,
  premiumTrialEnabled: args.billingConfig.premiumTrialEnabled,
  trialEnd: args.entitlement.trialEnd ?? null,
  trialReminderKey: args.entitlement.stripeSubscriptionId && args.entitlement.trialEnd
    ? `${args.entitlement.stripeSubscriptionId}:${args.entitlement.trialEnd.getTime()}` : null,
  premiumActive: args.entitlement.premiumActive,
  planInterval: args.entitlement.planInterval,
  billingStatus: args.entitlement.billingStatus,
  effectiveSource: args.entitlement.effectiveSource,
  cancelAtPeriodEnd: args.entitlement.cancelAtPeriodEnd,
  currentPeriodEnd: args.entitlement.currentPeriodEnd?.toDate?.() ?? null,
  stripeCustomerId: args.entitlement.stripeCustomerId,
  hasSubscriptionHistory: Boolean(args.entitlement.stripeSubscriptionId),
  betaOverrideActive: args.entitlement.betaOverrideActive,
  checkoutEnabled: args.billingConfig.checkoutEnabled && args.hostedAuthEnabled && !readLocalTestAccount(),
  billingEnabled: args.billingConfig.billingEnabled,
  annualPromoActive: args.billingConfig.annualPromoActive,
  monthlyDisplayPrice: args.billingConfig.monthlyDisplayPrice,
  annualDisplayPrice: args.billingConfig.annualDisplayPrice,
  error: args.error,
  openCheckout: args.openCheckout,
  openBillingPortal: args.openBillingPortal,
});

/** Shared fetch helper for authenticated billing POST endpoints. */
const fetchBillingAction = async (
  currentUser: NonNullable<ReturnType<typeof useAuth>['user']>,
  endpoint: string,
  body?: Record<string, unknown>
) => {
  if (getSelectedAuthBackend() === 'clerk') {
    const response = await fetchBetaApi(endpoint, {
      method: 'POST',
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { response, data: await response.json().catch(() => ({})) };
  }
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: await createAuthHeaders(() => currentUser.getIdToken()),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  return {
    response,
    data: await response.json().catch(() => ({})),
  };
};

/** Creates the billing action callbacks used by the entitlement provider. */
const useBillingActions = (
  user: ReturnType<typeof useAuth>['user'],
  checkoutEnabled: boolean,
  localFixtureActive: boolean,
) => {
  /** Returns the current signed-in user or throws a user-facing error for billing actions. */
  const requireBillingUser = useCallback(() => {
    if (localFixtureActive) {
      throw new Error('Billing is unavailable for local test accounts.');
    }
    if (!user) {
      throw new Error('Sign in before starting billing actions.');
    }

    return user;
  }, [localFixtureActive, user]);

  /** Returns billing availability or throws a user-facing error for checkout attempts. */
  const requireCheckoutEnabled = useCallback(() => {
    if (!checkoutEnabled) {
      throw new Error('Billing is not available on this deployment yet.');
    }
  }, [checkoutEnabled]);

  /** Starts a Stripe checkout flow for the selected billing interval. */
  const openCheckout = useCallback(async (plan: 'monthly' | 'annual', trial?: TrialChoice): Promise<void> => {
    const currentUser = requireBillingUser();
    requireCheckoutEnabled();

    const { response, data } = await fetchBillingAction(currentUser, '/api/billing/checkout', { plan, ...(trial ? { trial } : {}) });
    if (trial && response.ok && data.trialStarted === true) {
      window.location.reload();
      return;
    }
    if (!response.ok || typeof data.url !== 'string') {
      throw new Error(typeof data.error === 'string' ? data.error : 'Unable to start checkout right now.');
    }

    redirectToBillingUrl(data.url);
  }, [requireBillingUser, requireCheckoutEnabled]);

  /** Opens the Stripe billing portal for an existing customer. */
  const openBillingPortal = useCallback(async (trialCard?: boolean): Promise<void> => {
    const currentUser = requireBillingUser();

    const { response, data } = await fetchBillingAction(currentUser, '/api/billing/portal', trialCard ? { trialCard } : undefined);
    if (!response.ok || typeof data.url !== 'string') {
      throw new Error(typeof data.error === 'string' ? data.error : 'Unable to open billing management right now.');
    }

    redirectToBillingUrl(data.url);
  }, [requireBillingUser]);

  return { openCheckout, openBillingPortal };
};

/** Provides one app-readable entitlement source of truth on top of auth. */
export const EntitlementProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { hostedAuthEnabled, status, user } = useAuth();
  const billingConfig = useBillingConfigState();
  const [entitlement, setEntitlement] = useState<UserEntitlementDocument>(DEFAULT_ENTITLEMENT);
  const [entitlementStatus, setEntitlementStatus] = useState<EntitlementStatus>(hostedAuthEnabled ? 'loading' : 'disabled');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = resolveEntitlementEffect(
      { hostedAuthEnabled, status, user },
      {
        setEntitlement,
        setEntitlementStatus,
        setError,
      }
    );

    if (!unsubscribe) {
      return;
    }

    // skipcq: JS-0045 React effects intentionally return cleanup callbacks.
    return function cleanupEntitlementSubscription() {
      unsubscribe();
    };
  }, [hostedAuthEnabled, status, user]);
  const { openCheckout, openBillingPortal } = useBillingActions(
    user,
    billingConfig.checkoutEnabled && hostedAuthEnabled && !readLocalTestAccount(),
    Boolean(readLocalTestAccount()),
  );

  const value = useMemo<EntitlementContextValue>(
    () =>
      createEntitlementContextValue({
        billingConfig,
        entitlement,
        entitlementStatus,
        error,
        hostedAuthEnabled,
        openBillingPortal,
        openCheckout,
      }),
    [billingConfig, entitlement, entitlementStatus, error, hostedAuthEnabled, openBillingPortal, openCheckout]
  );

  return <EntitlementContext.Provider value={value}>{children}</EntitlementContext.Provider>;
};

/** Reads the current billing and entitlement state for the hosted product surfaces. */
export const useEntitlement = (): EntitlementContextValue => {
  const context = useContext(EntitlementContext);
  if (!context) {
    throw new Error('useEntitlement must be used within EntitlementProvider');
  }
  return context;
};
