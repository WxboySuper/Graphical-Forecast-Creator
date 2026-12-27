/**
 * Entitlement-provider test boundary: this suite verifies authentication-aware
 * entitlement loading, local-account behavior, Firestore updates, and exposed
 * billing state consumed by gated UI.
 */
import { renderHook, act } from '@testing-library/react';
import { EntitlementProvider, useEntitlement } from './EntitlementProvider';
import { useAuth } from '../auth/AuthProvider';
import { onSnapshot } from 'firebase/firestore';
import { readLocalTestAccount } from '../lib/localTestAccount';
import { fetchBetaApi, isBetaClerkD1Mode } from '../lib/betaApi';

// Mock useAuth
jest.mock('../auth/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../lib/localTestAccount', () => ({
  readLocalTestAccount: jest.fn(() => null),
}));

jest.mock('../lib/betaApi', () => ({
  fetchBetaApi: jest.fn(),
  isBetaClerkD1Mode: jest.fn(() => false),
  isBetaSessionInitializing: jest.fn(() => false),
}));

// Mock lib/firebase
jest.mock('../lib/firebase', () => ({
  db: {},
  requireDb: jest.fn(() => ({})),
}));

// Mock firestore doc and onSnapshot
jest.mock('firebase/firestore', () => ({
  doc: jest.fn(() => ({ id: 'mock-doc' })),
  onSnapshot: jest.fn(),
}));

describe('EntitlementProvider', () => {

  beforeEach(() => {
    jest.clearAllMocks();
    (isBetaClerkD1Mode as jest.Mock).mockReturnValue(false);
    global.fetch = jest.fn();
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: false,
      status: 'signed_out',
      user: null,
    });
    (readLocalTestAccount as jest.Mock).mockReturnValue(null);
    
    // Do not mock window.location here if it causes issues
  });

  const expectInvalidEntitlementDocumentToBeFree = async (document: Record<string, unknown>) => {
    (onSnapshot as jest.Mock).mockImplementation((_reference, onNext) => {
      onNext({ exists: () => true, data: () => document });
      return jest.fn();
    });
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_in',
      user: { uid: 'user-123', getIdToken: jest.fn().mockResolvedValue('token') },
    });

    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.premiumActive).toBe(false);
    expect(result.current.betaOverrideActive).toBe(false);
    expect(result.current.effectiveSource).toBe('none');
    return result.current;
  };

  test('provides disabled status when hosted auth is disabled', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ billingEnabled: false }),
    });

    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.entitlementStatus).toBe('disabled');
  });

  test('subscribes to entitlements when signed in and hosted mode active', async () => {
    const mockUnsubscribe = jest.fn();
    (onSnapshot as jest.Mock).mockReturnValue(mockUnsubscribe);

    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_in',
      user: { uid: 'user-123', getIdToken: jest.fn().mockResolvedValue('token') },
    });

    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ billingEnabled: true, checkoutEnabled: true }),
    });

    const { unmount } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(onSnapshot).toHaveBeenCalled();
    
    unmount();
    expect(mockUnsubscribe).toHaveBeenCalled();
  });

  test('treats an active beta override as premium and gives it source precedence', async () => {
    const mockUnsubscribe = jest.fn();
    (onSnapshot as jest.Mock).mockImplementation((_reference, onNext) => {
      onNext({
        exists: () => true,
        data: () => ({
          uid: 'user-123',
          betaOverrideActive: true,
          premiumActive: false,
          effectiveSource: 'stripe',
        }),
      });
      return mockUnsubscribe;
    });
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_in',
      user: { uid: 'user-123', getIdToken: jest.fn().mockResolvedValue('token') },
    });
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ billingEnabled: true }),
    });

    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.entitlementStatus).toBe('premium');
    expect(result.current.premiumActive).toBe(true);
    expect(result.current.betaOverrideActive).toBe(true);
    expect(result.current.effectiveSource).toBe('beta_override');
  });

  test('ignores an entitlement document whose uid belongs to another user', async () => {
    const entitlement = await expectInvalidEntitlementDocumentToBeFree({
      uid: 'other-user',
      premiumActive: true,
      betaOverrideActive: true,
      effectiveSource: 'beta_override',
    });
    expect(entitlement.entitlementStatus).toBe('free');
  });

  test('still trusts a legacy entitlement document that has no uid field', async () => {
    (onSnapshot as jest.Mock).mockImplementation((_reference, onNext) => {
      onNext({ exists: () => true, data: () => ({ premiumActive: true, effectiveSource: 'stripe' }) });
      return jest.fn();
    });
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_in',
      user: { uid: 'user-123', getIdToken: jest.fn().mockResolvedValue('token') },
    });

    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.premiumActive).toBe(true);
  });

  test('keeps a user without an entitlement document on the free tier', async () => {
    (onSnapshot as jest.Mock).mockImplementation((_reference, onNext) => {
      onNext({ exists: () => false });
      return jest.fn();
    });
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_in',
      user: { uid: 'user-123', getIdToken: jest.fn().mockResolvedValue('token') },
    });
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ billingEnabled: true }),
    });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.entitlementStatus).toBe('free');
    expect(result.current.premiumActive).toBe(false);
    expect(result.current.error).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(
      'No entitlement record was found for this signed-in account; using the free tier.'
    );
    warnSpy.mockRestore();
  });

  test('openCheckout calls API', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_in',
      user: { uid: 'user-123', getIdToken: jest.fn().mockResolvedValue('token') },
    });

    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({ // billing config
        ok: true,
        json: () => Promise.resolve({ billingEnabled: true, checkoutEnabled: true }),
      })
      .mockResolvedValueOnce({ // checkout action
        ok: true,
        json: () => Promise.resolve({ url: 'https://checkout.stripe.com/checkout' }),
      });

    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // We can't easily test the redirect without crashing JSDOM in some envs,
    // but we can test that the fetch was called.
    // We catch the error that JSDOM throws on navigation.
    try {
      await act(async () => {
        await result.current.openCheckout('monthly');
      });
    } catch {
      // Ignore navigation error
    }

    expect(global.fetch).toHaveBeenCalledWith('/api/billing/checkout', expect.any(Object));
  });

  test('openCheckout uses the Clerk-authenticated beta Worker in beta mode', async () => {
    (isBetaClerkD1Mode as jest.Mock).mockReturnValue(true);
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_in',
      user: { uid: 'clerk-user', getIdToken: jest.fn() },
    });
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ billingEnabled: true, checkoutEnabled: true }),
    });
    (fetchBetaApi as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: 'https://checkout.stripe.com/checkout' }),
    });

    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await act(async () => {
      try { await result.current.openCheckout('monthly'); } catch { /* Ignore JSDOM navigation errors. */ }
    });

    expect(fetchBetaApi).toHaveBeenCalledWith('/api/billing/checkout', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ plan: 'monthly' }),
    }));
    expect((useAuth as jest.Mock).mock.results[0].value.user.getIdToken).not.toHaveBeenCalled();
  });

  test('refreshes the beta entitlement when the window regains focus after checkout', async () => {
    (isBetaClerkD1Mode as jest.Mock).mockReturnValue(true);
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_in',
      user: { uid: 'clerk-user', getIdToken: jest.fn() },
    });
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
    const entitlementResponse = (premiumActive: boolean) => ({
      ok: true,
      json: () => Promise.resolve({ entitlement: { uid: 'clerk-user', premiumActive } }),
    });
    (fetchBetaApi as jest.Mock)
      .mockResolvedValueOnce(entitlementResponse(false))
      .mockResolvedValue(entitlementResponse(true));

    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(result.current.premiumActive).toBe(false);

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(result.current.premiumActive).toBe(true);
  });

  test('openCheckout throws error if user not signed in', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_out',
      user: null,
    });

    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });

    await act(async () => {
      await expect(result.current.openCheckout('monthly')).rejects.toThrow('Sign in before starting billing actions.');
    });
  });

  test('openCheckout rejects redirect URLs outside the Stripe allowlist', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_in',
      user: { uid: 'user-123', getIdToken: jest.fn().mockResolvedValue('token') },
    });
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ billingEnabled: true, checkoutEnabled: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ url: 'https://checkout.stripe.com.evil.example/checkout' }),
      });

    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await expect(result.current.openCheckout('monthly')).rejects.toThrow(
      'Billing returned an invalid redirect URL.'
    );
  });

  const expectCheckoutBlocked = async ({
    hostedAuthEnabled,
    localTestAccount,
    expectedMessage,
  }: {
    hostedAuthEnabled: boolean;
    localTestAccount: 'premium' | null;
    expectedMessage: string;
  }) => {
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled,
      status: 'signed_in',
      user: { uid: 'user-123', getIdToken: jest.fn().mockResolvedValue('token') },
    });
    (readLocalTestAccount as jest.Mock).mockReturnValue(localTestAccount);
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ billingEnabled: true, checkoutEnabled: true }),
    });

    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await expect(result.current.openCheckout('monthly')).rejects.toThrow(expectedMessage);
    expect(global.fetch).not.toHaveBeenCalledWith('/api/billing/checkout', expect.any(Object));
  };

  test('openCheckout rejects when hosted auth is disabled', async () => {
    await expectCheckoutBlocked({
      hostedAuthEnabled: false,
      localTestAccount: null,
      expectedMessage: 'Billing is not available on this deployment yet.',
    });
    expect(global.fetch).toHaveBeenCalledWith('/api/billing/config');
  });

  test('openCheckout rejects for local test accounts', async () => {
    await expectCheckoutBlocked({
      hostedAuthEnabled: true,
      localTestAccount: 'premium',
      expectedMessage: 'Billing is unavailable for local test accounts.',
    });
    expect(global.fetch).toHaveBeenCalledWith('/api/billing/config');
  });
  test('keeps the Clerk trial end date through entitlement normalization', async () => {
    (isBetaClerkD1Mode as jest.Mock).mockReturnValue(true);
    (fetchBetaApi as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        entitlement: {
          uid: 'user-123', premiumActive: false, billingStatus: 'trialing', effectiveSource: 'stripe',
          stripeCustomerId: 'cus_trial', stripeSubscriptionId: 'sub_trial', trialEnd: '2026-12-30T00:00:00.000Z',
        },
      }),
    });
    (useAuth as jest.Mock).mockReturnValue({
      hostedAuthEnabled: true,
      status: 'signed_in',
      user: { uid: 'user-123', getIdToken: jest.fn().mockResolvedValue('token') },
    });
    const { result } = renderHook(() => useEntitlement(), {
      wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.trialEnd?.toISOString()).toBe('2026-12-30T00:00:00.000Z');
    expect(result.current.trialReminderKey).toBe(`sub_trial:${Date.parse('2026-12-30T00:00:00.000Z')}`);
  });

  describe('subscription history', () => {
    const subscriptionEntitlement = (overrides: Record<string, unknown>) => ({
      uid: 'user-123',
      premiumActive: false,
      effectiveSource: 'none',
      planInterval: null,
      billingStatus: 'inactive',
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      betaOverrideActive: false,
      ...overrides,
    });

    const renderSignedInEntitlement = async (document: Record<string, unknown>) => {
      (onSnapshot as jest.Mock).mockImplementation((_reference, onNext) => {
        onNext({ exists: () => true, data: () => document });
        return jest.fn();
      });
      (useAuth as jest.Mock).mockReturnValue({
        hostedAuthEnabled: true,
        status: 'signed_in',
        user: { uid: 'user-123', getIdToken: jest.fn().mockResolvedValue('token') },
      });
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ billingEnabled: true, checkoutEnabled: true }),
      });
      const { result } = renderHook(() => useEntitlement(), {
        wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      return result;
    };

    test('reports a subscription that existed once its subscription id is on record', async () => {
      const result = await renderSignedInEntitlement(subscriptionEntitlement({ stripeSubscriptionId: 'sub_1', stripeCustomerId: 'cus_1' }));

      expect(result.current.hasSubscriptionHistory).toBe(true);
    });

    test('reads subscription history from the Clerk worker record after Premium ends', async () => {
      (isBetaClerkD1Mode as jest.Mock).mockReturnValue(true);
      (fetchBetaApi as jest.Mock).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          entitlement: subscriptionEntitlement({ effectiveSource: 'none', stripeCustomerId: 'cus_1', stripeSubscriptionId: 'sub_1', billingStatus: 'canceled' }),
        }),
      });
      (useAuth as jest.Mock).mockReturnValue({
        hostedAuthEnabled: true,
        status: 'signed_in',
        user: { uid: 'user-123', getIdToken: jest.fn().mockResolvedValue('token') },
      });
      const { result } = renderHook(() => useEntitlement(), {
        wrapper: ({ children }) => <EntitlementProvider>{children}</EntitlementProvider>,
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(result.current.premiumActive).toBe(false);
      expect(result.current.hasSubscriptionHistory).toBe(true);
    });

    test('does not treat a Stripe customer alone as subscription history', async () => {
      const result = await renderSignedInEntitlement(subscriptionEntitlement({ stripeCustomerId: 'cus_1' }));

      expect(result.current.hasSubscriptionHistory).toBe(false);
    });
  });
});
