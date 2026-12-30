/**
 * Account billing card. It renders entitlement and subscription actions, tracks
 * request state, and delegates billing operations to the account controller.
 */
import React, { useState } from 'react';
import { Crown, ChevronDown, Gift, LoaderCircle } from 'lucide-react';
import { MARKETING_PRICING_URL } from '../config/marketingLinks';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card';
import { useEntitlement, type TrialChoice } from '../billing/EntitlementProvider';
import {
  getBillingSupportCopy,
  getCancellationCopy,
  getCurrentPlanPrice,
  getDisplayBillingStatus,
  isIncludedPremium,
  getPlanLabel,
  getPricingButtonVariant,
} from './accountPageUtils';
import { AccountSummaryTile } from './AccountSummaryTile';

/** Billing header showing the current plan label. */
const BillingCardHeader: React.FC<{ premiumActive: boolean; planLabel: string; included?: boolean }> = ({ premiumActive, planLabel, included }) => (
  <CardHeader className="account-section-header">
    <div className="account-section-topline">
      <div className="account-section-copy">
        <CardTitle className="text-2xl">Billing & Premium</CardTitle>
        <CardDescription>
          Premium funds hosted sync and storage. Core forecasting workflows remain free.
        </CardDescription>
      </div>
      <Badge
        variant={premiumActive && !included ? 'success' : 'outline'}
        className={included ? 'account-plan-badge account-plan-badge-included' : 'account-plan-badge'}
      >
        {included ? <Gift className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> : null}
        {planLabel}
      </Badge>
    </div>
  </CardHeader>
);

/** Compact billing status and price summary. */
const BillingSummaryGrid: React.FC<{ billingStatus: string; currentPlanPrice: string }> = ({ billingStatus, currentPlanPrice }) => (
  <div className="account-summary-grid">
    <AccountSummaryTile label="Billing status" value={billingStatus || 'inactive'} />
    <AccountSummaryTile label="Current plan price" value={currentPlanPrice} />
  </div>
);

type CheckoutPlan = 'monthly' | 'annual';

const TRIAL_COLLAPSED_KEY = 'gfc.trialOfferCollapsed';

/** Remembers on this device whether the trial offer is folded away. Blocked storage only loses the memory. */
const useTrialCollapse = (): [boolean, () => void] => {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(TRIAL_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const toggle = () => {
    setCollapsed(!collapsed);
    try {
      window.localStorage.setItem(TRIAL_COLLAPSED_KEY, String(!collapsed));
    } catch {
      /* The choice lasts for this visit. */
    }
  };
  return [collapsed, toggle];
};

/** Upgrade buttons that start Stripe checkout for a free account. */
const UpgradeButtons: React.FC<{
  disabled: boolean;
  submittingPlan: CheckoutPlan | null;
  annualDisplayPrice: string;
  monthlyDisplayPrice: string;
  onCheckout: (plan: CheckoutPlan) => void;
}> = ({ disabled, submittingPlan, annualDisplayPrice, monthlyDisplayPrice, onCheckout }) => (
  <>
    <Button disabled={disabled} onClick={() => onCheckout('annual')}>
      {submittingPlan === 'annual' ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <Crown className="mr-2 h-4 w-4" />}
      Upgrade annual ({annualDisplayPrice})
    </Button>
    <Button variant="outline" disabled={disabled} onClick={() => onCheckout('monthly')}>
      {submittingPlan === 'monthly' ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : null}
      Upgrade monthly ({monthlyDisplayPrice})
    </Button>
  </>
);

/** Billing management and pricing navigation actions. */
const BillingActionRow: React.FC<{
  stripeCustomerId: string | null;
  billingEnabled: boolean;
  openingPortal: boolean;
  premiumActive: boolean;
  onOpenPortal: () => void;
  upgrade: React.ReactNode;
}> = ({ stripeCustomerId, billingEnabled, openingPortal, premiumActive, onOpenPortal, upgrade }) => (
  <div className="account-button-row">
    {stripeCustomerId && billingEnabled ? (
      <Button variant="outline" onClick={onOpenPortal} disabled={openingPortal}>
        {openingPortal ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : null}
        Manage Subscription
      </Button>
    ) : null}
    {upgrade}
    <Button asChild variant={premiumActive ? getPricingButtonVariant(premiumActive) : 'outline'}>
      <a href={MARKETING_PRICING_URL} target="_blank" rel="noreferrer">
        View Pricing
      </a>
    </Button>
  </div>
);

/** Supporting copy and error state inside the billing card body. */
const BillingCardMessages: React.FC<{
  supportCopy: string | null;
  cancellationCopy: string | null;
  portalMessage: string | null;
  error: string | null;
}> = ({ supportCopy, cancellationCopy, portalMessage, error }) => (
  <>
    {supportCopy ? <p className="text-sm text-muted-foreground">{supportCopy}</p> : null}
    {cancellationCopy ? <p className="text-sm text-muted-foreground">{cancellationCopy}</p> : null}
    {portalMessage || error ? <p className="text-sm text-destructive">{portalMessage ?? error}</p> : null}
  </>
);

/** Placeholder shown until entitlement resolves: no plan claim, price, or checkout. */
const BillingCardLoading: React.FC = () => (
  <Card className="account-surface-card">
    <BillingCardHeader premiumActive={false} planLabel="Loading plan" />
    <CardContent className="account-section-content">
      <p className="text-sm text-muted-foreground">Loading your plan and billing status.</p>
    </CardContent>
  </Card>
);

/** Main billing card for subscription state and management. */
export const AccountBillingCard: React.FC = () => {
  const {
    annualPromoActive,
    annualDisplayPrice,
    billingEnabled,
    billingStatus,
    cancelAtPeriodEnd,
    checkoutEnabled,
    currentPeriodEnd,
    effectiveSource,
    entitlementStatus,
    error,
    monthlyDisplayPrice,
    openBillingPortal,
    openCheckout,
    planInterval,
    premiumActive,
    premiumTrialEnabled,
    trialEnd,
    stripeCustomerId,
  } = useEntitlement();
  const [portalMessage, setPortalMessage] = useState<string | null>(null);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [submittingPlan, setSubmittingPlan] = useState<CheckoutPlan | null>(null);
  const [trialCollapsed, toggleTrial] = useTrialCollapse();
  // Until entitlement resolves, the default free state must not read as a plan claim or offer checkout.
  if (entitlementStatus === 'loading') {
    return <BillingCardLoading />;
  }
  const included = isIncludedPremium(premiumActive, effectiveSource, billingStatus);
  const shownInterval = included ? null : planInterval;
  const currentPlanPrice = getCurrentPlanPrice(premiumActive, shownInterval, monthlyDisplayPrice, annualDisplayPrice);
  const planLabel = included ? 'Included Premium' : getPlanLabel(premiumActive, planInterval, effectiveSource);
  const supportCopy = getBillingSupportCopy(effectiveSource, premiumActive, annualPromoActive);
  // Beta access does not end with a Stripe subscription, so no end date applies to it.
  const cancellationCopy = effectiveSource === 'beta_override'
    ? null
    : getCancellationCopy(premiumActive, cancelAtPeriodEnd, currentPeriodEnd);
  const hideTrialStatus = !premiumTrialEnabled && trialEnd && ['trialing', 'paused'].includes(billingStatus);
  const displayBillingStatus = getDisplayBillingStatus(billingStatus, premiumActive, Boolean(cancellationCopy), Boolean(hideTrialStatus));

  /** Opens the Stripe billing portal and surfaces failures in the card. */
  const handleOpenPortal = async (trialCard?: boolean) => {
    setPortalMessage(null);
    setOpeningPortal(true);
    try {
      if (trialCard) await openBillingPortal(true);
      else await openBillingPortal();
    } catch (nextError) {
      setPortalMessage(nextError instanceof Error ? nextError.message : 'Unable to open billing management right now.');
    } finally {
      setOpeningPortal(false);
    }
  };

  /** Starts Stripe checkout for one billing interval and surfaces failures in the card. */
  const handleCheckout = async (plan: CheckoutPlan, trial?: TrialChoice) => {
    setPortalMessage(null);
    setSubmittingPlan(plan);
    try {
      if (trial) await openCheckout(plan, trial);
      else await openCheckout(plan);
    } catch (nextError) {
      setPortalMessage(nextError instanceof Error ? nextError.message : 'Unable to start checkout right now.');
    } finally {
      setSubmittingPlan(null);
    }
  };

  /** Wraps checkout so button handlers stay synchronous. */
  const handleCheckoutClick = (plan: CheckoutPlan) => {
    handleCheckout(plan).catch(() => undefined);
  };

  const upgrade = premiumActive ? null : (
    <UpgradeButtons
      disabled={!checkoutEnabled || submittingPlan !== null}
      submittingPlan={submittingPlan}
      annualDisplayPrice={annualDisplayPrice}
      monthlyDisplayPrice={monthlyDisplayPrice}
      onCheckout={handleCheckoutClick}
    />
  );

  /** Wraps the portal action so button handlers stay synchronous. */
  const handleOpenPortalClick = () => {
    handleOpenPortal().catch(() => undefined);
  };

  return (
    <Card className="account-surface-card">
      <BillingCardHeader premiumActive={premiumActive} planLabel={planLabel} included={included} />
      <CardContent className="account-section-content">
        <BillingSummaryGrid billingStatus={displayBillingStatus} currentPlanPrice={
          premiumTrialEnabled && trialEnd && billingStatus === 'trialing' ? 'Free during trial' : currentPlanPrice
        } />
        <BillingCardMessages
          supportCopy={supportCopy}
          cancellationCopy={cancellationCopy}
          portalMessage={portalMessage}
          error={error}
        />
        {!premiumActive && !checkoutEnabled ? (
          <p className="text-sm text-muted-foreground">Upgrading is not available on this deployment yet.</p>
        ) : null}
        {premiumTrialEnabled && checkoutEnabled && (!trialEnd || !['trialing', 'paused'].includes(billingStatus)) ? (
          <section className="account-trial-offer">
            <h3>
              <button type="button" className="account-trial-toggle" aria-expanded={!trialCollapsed} onClick={toggleTrial}>
                <Gift className="h-5 w-5" aria-hidden="true" />
                <span>Try Premium free for one month</span>
                <ChevronDown className="account-trial-chevron h-4 w-4" aria-hidden="true" />
              </button>
            </h3>
            {trialCollapsed ? null : billingStatus === 'active' ? (
              <>
                <p>No new card is needed. Start 30 free days on your current subscription. Your plan resumes at its regular price after the trial if a card is on file.</p>
                <div className="account-button-row">
                  <Button disabled={submittingPlan !== null} onClick={() => void handleCheckout(planInterval ?? 'monthly', 'no_card')}>
                    Start trial on current subscription
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p>Get 30 days of Premium free. No card is needed. You only pay after the trial if you add a card. Without a card, Premium pauses and you can still view your saved products.</p>
                <div className="account-button-row">
                  <Button disabled={submittingPlan !== null} onClick={() => void handleCheckout('monthly', 'no_card')}>Start without a card</Button>
                  <Button variant="outline" disabled={submittingPlan !== null} onClick={() => void handleCheckout('monthly', 'with_card')}>Start and add a card</Button>
                </div>
                <p className="account-trial-fineprint">Monthly renewal costs {monthlyDisplayPrice}.</p>
              </>
            )}
          </section>
        ) : null}
        {premiumTrialEnabled && trialEnd && billingStatus === 'trialing' ? (
          <div>
            <p>Your trial ends on {trialEnd.toLocaleDateString()}. Premium pauses at the end if there is no card on file.</p>
            <Button disabled={openingPortal} onClick={() => void handleOpenPortal(true)}>Manage renewal card</Button>
          </div>
        ) : null}
        {premiumTrialEnabled && trialEnd && billingStatus === 'paused' ? (
          <div>
            <p>Your trial ended on {trialEnd.toLocaleDateString()}. Your saved products are still available to view. Adding a card resumes paid Premium.</p>
            <Button disabled={openingPortal} onClick={() => void handleOpenPortal(true)}>Add a card and resume</Button>
          </div>
        ) : null}
        <BillingActionRow
          stripeCustomerId={stripeCustomerId}
          billingEnabled={billingEnabled}
          openingPortal={openingPortal}
          premiumActive={premiumActive}
          onOpenPortal={handleOpenPortalClick}
          upgrade={upgrade}
        />
      </CardContent>
    </Card>
  );
};
