/**
 * Dashboard layout for the signed-in account page: identity header, account
 * totals, device activity, and the plan and deletion column.
 */
import React, { useMemo } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router";
import { Cloud, LogOut } from "lucide-react";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { useEntitlement } from "../billing/EntitlementProvider";
import ContactEmailLink from "../components/ContactEmailLink";
import { useUserMetrics } from "../metrics/useUserMetrics";
import { useCloudCycles } from "../hooks/useCloudCycles";
import type { RootState } from "../store";
import { selectForecastCycle, selectSavedCyclesForActiveWorkspace } from "../store/forecastSlice";
import { computeHomeStats } from "./homeUtils";
import { formatLastActiveDate, type SyncStatusMeta } from "./accountPageUtils";
import { AccountBillingCard } from "./AccountBillingCard";
import { AccountDeletionCard } from "./AccountDeletionCard";
import { AccountSummaryTile as SummaryTile } from "./AccountSummaryTile";

/** Name, sign-in details, plan and the page's main actions. */
export const AccountDashboardHeader: React.FC<{
  name: string;
  email: string;
  providerLabels: string[];
  statusMeta: SyncStatusMeta;
  onOpenForecast: () => void;
  onSignOut: () => void;
}> = ({ name, email, providerLabels, statusMeta, onOpenForecast, onSignOut }) => {
  const { premiumActive } = useEntitlement();
  return (
    <header className="account-dash-head">
      <div className="account-dash-avatar" aria-hidden="true">{(name || email).charAt(0).toUpperCase()}</div>
      <div className="account-dash-who">
        <h1>Account</h1>
        <p>{name ? <><strong>{name}</strong> · </> : null}<span>{email}</span> · Signed in with{" "}
          {(providerLabels.length > 0 ? providerLabels : ["Unavailable"]).map((label, index) => (
            <React.Fragment key={label}>{index > 0 ? ", " : null}<span>{label}</span></React.Fragment>
          ))}
        </p>
      </div>
      {premiumActive ? <Badge variant="success">Premium</Badge> : null}
      <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
      <div className="account-dash-actions">
        <Button variant="ghost" asChild>
          <Link to="/forecast" onClick={onOpenForecast}>Open Forecast</Link>
        </Button>
        {premiumActive ? (
          <Button asChild>
            <Link to="/cloud"><Cloud className="mr-2 h-4 w-4" />Open Cloud Library</Link>
          </Button>
        ) : null}
        <Button variant="outline" onClick={onSignOut}>
          <LogOut className="mr-2 h-4 w-4" />
          Sign Out
        </Button>
      </div>
    </header>
  );
};

/** Activity counted on this device, plus the account's last active day. */
const DeviceActivityCard: React.FC<{ lastActive: string }> = ({ lastActive }) => {
  const forecastCycle = useSelector(selectForecastCycle);
  const savedCycles = useSelector(selectSavedCyclesForActiveWorkspace);
  const lifetimeStats = useSelector((state: RootState) => state.forecast.lifetimeCycleStats);
  const localStats = useMemo(
    () => computeHomeStats(forecastCycle, savedCycles, lifetimeStats),
    [forecastCycle, savedCycles, lifetimeStats],
  );

  return (
    <Card className="account-surface-card">
      <CardHeader className="account-section-header">
        <CardTitle className="text-xl">On this device</CardTitle>
        <p className="account-support-copy">Last active day: <strong>{lastActive}</strong></p>
      </CardHeader>
      <CardContent className="account-section-content">
        <div className="account-dash-local">
          <SummaryTile label="Forecast streak" value={`${localStats.forecastStreak}`} />
          <SummaryTile label="Total forecasts made" value={`${localStats.totalForecastsMade}`} />
          <SummaryTile label="Total cycles made" value={`${localStats.totalCyclesMade}`} />
        </div>
      </CardContent>
    </Card>
  );
};

/** Counts the saves that exist now; the lifetime metric misses saves made before it was recorded. */
const CloudSavesTile: React.FC = () => {
  const { cycles, loading, error } = useCloudCycles();
  let value = `${cycles.length}`;
  if (loading) value = "Loading...";
  else if (error && cycles.length === 0) value = "Unavailable";
  return <SummaryTile label="Cloud saves" value={value} />;
};

/** Account totals across the top, then the main column (children) beside plan and deletion. */
export const AccountMetrics: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { metrics, loading, error } = useUserMetrics();
  const show = (value: number) => (loading ? "Loading..." : `${value}`);

  return (
    <>
      <section className="account-dash-totals" aria-label="Account totals">
        <SummaryTile label="Active day streak" value={show(metrics.activeDayStreak)} />
        <SummaryTile label="Total active days" value={show(metrics.totalActiveDays)} />
        <SummaryTile label="Forecast saves" value={show(metrics.cyclesCreated)} />
        <CloudSavesTile />
        <SummaryTile label="Discussions saved" value={show(metrics.discussionsWritten)} />
        <SummaryTile label="Verification runs" value={show(metrics.verificationSessionsRun)} />
      </section>
      {error ? <p className="account-support-copy">{error}</p> : null}

      <div className="account-signed-grid">
        <div className="account-main-stack">
          <DeviceActivityCard lastActive={loading ? "Loading..." : formatLastActiveDate(metrics.lastActiveDate)} />
          {children}
        </div>
        <div className="account-side-stack">
          <AccountBillingCard />
          <AccountDeletionCard />
          <p className="account-support-copy">Questions, billing issues, or concerns? Email <ContactEmailLink />.</p>
        </div>
      </div>
    </>
  );
};
