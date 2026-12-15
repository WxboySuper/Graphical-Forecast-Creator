import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import {
  PREMIUM_UPGRADE_SURVEY_GRACE_MS,
  clearPremiumUpgradeSurveyGrace,
  readPremiumUpgradeSurveyGraceUntilMs,
  startPremiumUpgradeSurveyGrace,
} from '../../lib/premiumUpgradeSurveyState';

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
  const tracked = useRef<{ userId?: string; premium?: boolean }>({});
  const checkoutGraceApplied = useRef<string | null>(null);

  /** Bumps grace revision so survey eligibility re-reads session grace. */
  function bumpGraceRevision() {
    setGraceEpoch((value) => value + 1);
  }

  useEffect(() => {
    if (!userId || entitlementLoading) return;
    if (tracked.current.userId !== userId) {
      tracked.current = { userId, premium: premiumActive };
      return;
    }
    const wasPremium = tracked.current.premium;
    tracked.current.premium = premiumActive;
    if (wasPremium === false && premiumActive) {
      startPremiumUpgradeSurveyGrace(userId, Date.now() + PREMIUM_UPGRADE_SURVEY_GRACE_MS);
      bumpGraceRevision();
    }
  }, [entitlementLoading, premiumActive, userId]);

  useEffect(() => {
    if (!userId || !paidPremium) return;
    const checkout = new URLSearchParams(location.search).get('checkout');
    if (checkout !== 'success') return;
    if (checkoutGraceApplied.current === userId) return;
    checkoutGraceApplied.current = userId;
    startPremiumUpgradeSurveyGrace(userId, Date.now() + PREMIUM_UPGRADE_SURVEY_GRACE_MS);
    bumpGraceRevision();
  }, [location.search, paidPremium, userId]);

  useEffect(() => {
    checkoutGraceApplied.current = null;
  }, [userId]);

  useEffect(() => {
    const untilMs = readPremiumUpgradeSurveyGraceUntilMs(userId);
    if (untilMs === null) return undefined;
    const delay = untilMs - Date.now();
    if (delay <= 0) {
      clearPremiumUpgradeSurveyGrace(userId);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      clearPremiumUpgradeSurveyGrace(userId);
      bumpGraceRevision();
    }, delay);
    // skipcq: JS-0045 -- React effects intentionally return cleanup callbacks.
    return () => window.clearTimeout(timer);
  }, [userId, graceEpoch]);

  return graceEpoch;
}