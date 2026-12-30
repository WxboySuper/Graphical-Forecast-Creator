/**
 * Provides account-page display and entitlement helpers for subscription and profile surfaces.
 * This module owns account presentation data shaping; authentication, billing state, and navigation remain provider or page responsibilities.
 */
import type { useAuth } from "../auth/AuthProvider";
import type { useEntitlement } from "../billing/EntitlementProvider";
import { PRICING_COPY } from "../billing/pricingCopy";
import type { BadgeProps } from "../components/ui/badge";

type SyncStatus = ReturnType<typeof useAuth>["settingsSyncStatus"];

export interface SyncStatusMeta {
  label: string;
  variant: BadgeProps["variant"];
}

/** Maps Firebase provider ids to short labels for the account UI. */
export const getProviderLabel = (providerId: string): string => {
  switch (providerId) {
    case "google.com":
      return "Google";
    case "password":
      return "Email / Password";
    default:
      return providerId;
  }
};

/** Converts the raw settings status into the compact account-page badge. */
export const getSyncStatusMeta = (settingsSyncStatus: SyncStatus): SyncStatusMeta => {
  switch (settingsSyncStatus) {
    case "synced":
      return { label: "Synced", variant: "success" };
    case "syncing":
      return { label: "Syncing", variant: "secondary" };
    case "error":
      return { label: "Needs Attention", variant: "warning" };
    case "disabled":
      return { label: "Local Only", variant: "outline" };
    case "idle":
    default:
      return { label: "Ready", variant: "secondary" };
  }
};

/** Returns the current plan label based on entitlement state. */
export const getPlanLabel = (
  premiumActive: boolean,
  planInterval: ReturnType<typeof useEntitlement>["planInterval"],
  effectiveSource: ReturnType<typeof useEntitlement>["effectiveSource"],
): string => {
  if (!premiumActive) return "Free Plan";
  if (planInterval === "annual") return "Premium Annual";
  if (planInterval === "monthly") return "Premium Monthly";
  return effectiveSource === "beta_override" ? "Premium Beta Access" : "Premium";
};

/** Returns the short helper copy used under the billing summary grid. */
export const getBillingSupportCopy = (
  effectiveSource: ReturnType<typeof useEntitlement>["effectiveSource"],
  premiumActive: boolean,
  annualPromoActive: boolean,
): string | null => {
  if (effectiveSource === "beta_override") {
    return "Premium is included on your account. You don't need a subscription.";
  }
  if (!premiumActive) return PRICING_COPY.downgradeSummary;
  if (annualPromoActive) return "Annual intro pricing is currently active on this deployment.";
  return null;
};

/** Returns the notice for a premium plan that is set to end, with the date access ends when known. */
export const getCancellationCopy = (
  premiumActive: boolean,
  cancelAtPeriodEnd: boolean,
  currentPeriodEnd: Date | null,
): string | null => {
  if (!premiumActive || !cancelAtPeriodEnd) return null;
  if (!currentPeriodEnd) return "Cancellation is scheduled. Premium stays active until the end of this billing period.";
  const endDate = currentPeriodEnd.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  return `Cancels on ${endDate}. Premium stays active until then.`;
};

/** Returns the pricing-button variant for the current entitlement state. */
export const getPricingButtonVariant = (premiumActive: boolean): "outline" | "default" =>
  premiumActive ? "outline" : "default";

/** Returns the current plan price shown in the billing summary card. */
export const getCurrentPlanPrice = (
  premiumActive: boolean,
  planInterval: ReturnType<typeof useEntitlement>["planInterval"],
  monthlyDisplayPrice: string,
  annualDisplayPrice: string,
): string => {
  if (!premiumActive) return "$0";
  if (planInterval === "annual") return annualDisplayPrice;
  if (planInterval === "monthly") return monthlyDisplayPrice;
  return "Included";
};

/** Formats a date-only YYYY-MM-DD activity key with the user's local calendar and browser locale. */
export const formatLastActiveDate = (value: string | null): string => {
  if (!value) return "No activity yet";
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
};

/** Returns the billing status to show. Internal states read as plain active or inactive. */
export const getDisplayBillingStatus = (
  billingStatus: string,
  premiumActive: boolean,
  canceling: boolean,
  hideTrialStatus: boolean,
): string => {
  if (canceling) return "canceling";
  if (!hideTrialStatus && billingStatus !== "pending_verification") return billingStatus;
  return premiumActive ? "active" : "inactive";
};

/** Subscription states where money is, or may still be, owed on a plan. */
const PAYABLE_STATUSES = ["active", "trialing", "past_due", "unpaid", "paused", "incomplete"];

/** True when Premium was granted to the account and no subscription is being paid for it. */
export const isIncludedPremium = (
  premiumActive: boolean,
  effectiveSource: ReturnType<typeof useEntitlement>["effectiveSource"],
  billingStatus: string,
): boolean => premiumActive && effectiveSource === "beta_override" && !PAYABLE_STATUSES.includes(billingStatus);
