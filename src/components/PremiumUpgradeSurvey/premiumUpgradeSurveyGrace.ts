import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import {
  PREMIUM_UPGRADE_SURVEY_GRACE_MS,
  clearPremiumUpgradeSurveyGrace,
  readPremiumUpgradeSurveyGraceUntilMs,
  startPremiumUpgradeSurveyGrace,
} from '../../lib/premiumUpgradeSurveyState';

type TrackedPremium = { userId?: string; premium?: boolean };

/** Updates tracked premium state and returns true when premium just activated for this account. */
function premiumJustActivated(
  tracked: { current: TrackedPremium },
  userId: string | undefined,
  premiumActive: boolean,
  entitlementLoading: boolean,
): boolean {
  if (!userId || entitlementLoading) return false;
  if (tracked.current.userId !== userId) {
    tracked.current = { userId, premium: premiumActive };
    return false;
  }
  const wasPremium = tracked.current.premium;
  tracked.current.premium = premiumActive;
  return wasPremium === false && premiumActive;
}

/** True when a successful checkout for this account still needs its grace window started. */
function shouldStartCheckoutGrace(
  userId: string,
  paidPremium: boolean,
  checkout: string | null,
  appliedForUserId: string | null,
): boolean {
  if (!paidPremium) return false;
  if (checkout !== 'success') return false;
  return appliedForUserId !== userId;
}

/** Returns ms until grace expiry, clearing an expired marker. Null when no grace timer is needed. */
function readGraceDelayMs(userId: string | undefined): number | null {
  const untilMs = readPremiumUpgradeSurveyGraceUntilMs(userId);
  if (untilMs === null) return null;
  const delay = untilMs - Date.now();
  if (delay <= 0) {
    clearPremiumUpgradeSurveyGrace(userId);
    return null;
  }
  return delay;
}

/**
 * Watches upgrade/checkout flows, maintains post-upgrade grace in sessionStorage,
 * and returns a bump counter so survey eligibility re-runs after grace is written.
 */
export function usePremiumUpgradeSurveyGrace(
  userId: string | undefined,
  premiumActive: boolean,
  paidPremium: boolean,
  entitlementLoading: boolean,
): number {
  const location = useLocation();
  const [graceEpoch, setGraceEpoch] = useState(0);
  const tracked = useRef<TrackedPremium>({});
  const checkoutGraceApplied = useRef<string | null>(null);

  /** Bumps grace revision so survey eligibility re-reads session grace. */
  function bumpGraceRevision() {
    setGraceEpoch((value) => value + 1);
  }

  useEffect(() => {
    if (userId && premiumJustActivated(tracked, userId, premiumActive, entitlementLoading)) {
      startPremiumUpgradeSurveyGrace(userId, Date.now() + PREMIUM_UPGRADE_SURVEY_GRACE_MS);
      bumpGraceRevision();
    }
  }, [entitlementLoading, premiumActive, userId]);

  useEffect(() => {
    const checkout = new URLSearchParams(location.search).get('checkout');
    if (userId && shouldStartCheckoutGrace(userId, paidPremium, checkout, checkoutGraceApplied.current)) {
      checkoutGraceApplied.current = userId;
      startPremiumUpgradeSurveyGrace(userId, Date.now() + PREMIUM_UPGRADE_SURVEY_GRACE_MS);
      bumpGraceRevision();
    }
  }, [location.search, paidPremium, userId]);

  useEffect(() => {
    checkoutGraceApplied.current = null;
  }, [userId]);

  useEffect(() => {
    const delay = readGraceDelayMs(userId);
    if (delay === null) return undefined;
    const timer = window.setTimeout(() => {
      clearPremiumUpgradeSurveyGrace(userId);
      bumpGraceRevision();
    }, delay);
    // skipcq: JS-0045 -- React effects intentionally return cleanup callbacks.
    return () => window.clearTimeout(timer);
  }, [userId, graceEpoch]);

  return graceEpoch;
}
