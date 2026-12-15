import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import {
  PREMIUM_UPGRADE_SURVEY_GRACE_MS,
  readPremiumUpgradeSurveyGraceUntilMs,
  startPremiumUpgradeSurveyGrace,
} from '../../lib/premiumUpgradeSurveyState';

/** Tracks in-session upgrades and opens a short grace window. */
export function useUpgradeGraceWatcher(
  userId: string | undefined,
  premiumActive: boolean,
  entitlementLoading: boolean,
): void {
  // skipcq: JS-W1042 -- explicit undefined means we have not observed premium status yet this session.
  const previousPremium = useRef<boolean | undefined>(undefined);

  useEffect(() => {
    if (!userId || entitlementLoading) return;
    const wasPremium = previousPremium.current;
    previousPremium.current = premiumActive;
    if (wasPremium === false && premiumActive) {
      startPremiumUpgradeSurveyGrace(userId, Date.now() + PREMIUM_UPGRADE_SURVEY_GRACE_MS);
    }
  }, [entitlementLoading, premiumActive, userId]);
}

/** After Stripe checkout redirect, premium may already be active before we can observe a transition. */
export function useCheckoutSuccessGrace(userId: string | undefined, paidPremium: boolean): void {
  const location = useLocation();

  useEffect(() => {
    if (!userId || !paidPremium) return;
    const checkout = new URLSearchParams(location.search).get('checkout');
    if (checkout !== 'success') return;
    startPremiumUpgradeSurveyGrace(userId, Date.now() + PREMIUM_UPGRADE_SURVEY_GRACE_MS);
  }, [location.search, paidPremium, userId]);
}

/** Re-render when a stored grace window ends so the survey can open without unrelated UI churn. */
export function useGraceExpiryTick(userId: string | undefined): void {
  const [, bump] = useState(0);
  const untilMs = readPremiumUpgradeSurveyGraceUntilMs(userId);

  useEffect(() => {
    if (untilMs === null) return undefined;
    const delay = untilMs - Date.now();
    if (delay <= 0) {
      bump((value) => value + 1);
      return undefined;
    }
    const timer = window.setTimeout(() => bump((value) => value + 1), delay);
    // skipcq: JS-0045 -- React effects intentionally return cleanup callbacks.
    return () => window.clearTimeout(timer);
  }, [untilMs]);
}