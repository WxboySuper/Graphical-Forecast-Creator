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
import { useAuth } from "../auth/AuthProvider";
import { useEntitlement } from "../billing/EntitlementProvider";
import ContactEmailLink from "../components/ContactEmailLink";
import { useUserMetrics } from "../metrics/useUserMetrics";
import { useCloudCycles } from "../hooks/useCloudCycles";
import type { CloudCycleMetadata } from "../types/cloudCycles";
import type { RootState } from "../store";
import { selectForecastCycle, selectSavedCyclesForActiveWorkspace, type LifetimeCycleStats, type SavedCycle } from "../store/forecastSlice";
import { resolveForecastWorkspaceId } from "../config/forecastWorkspaces";
import { countForecastMetrics } from "../utils/forecastMetrics";
import { computeHomeStats } from "./homeUtils";
import { formatLastActiveDate, type SyncStatusMeta } from "./accountPageUtils";
import {
  type AccountForecast,
  type AccountLifetimeTotals,
  cloudForecasts,
  combineAccountForecasts,
  combineLifetimeTotals,
  forecastKey,
  readDeviceForecasts,
} from "./accountForecastHistory";
import { type CloudSighting, recordCloudSightings } from "./accountCloudSightings";
import { AccountActivityCard } from "./AccountActivityCard";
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

/**
 * Lifetime totals across this device and the cloud saves the account has had,
 * plus the account's last active day. Only the streak is device-only.
 */
const TotalsCard: React.FC<{ lastActive: string; totals: AccountLifetimeTotals; streak: number }> = ({ lastActive, totals, streak }) => (
  <Card className="account-surface-card">
    <CardHeader className="account-section-header">
      <CardTitle className="text-xl">Forecast totals</CardTitle>
      <p className="account-support-copy">Last active day: <strong>{lastActive}</strong></p>
    </CardHeader>
    <CardContent className="account-section-content">
      <div className="account-dash-local">
        <SummaryTile label="Streak on this device" value={`${streak}`} />
        <SummaryTile label="Total forecasts made" value={`${totals.forecasts}`} />
        <SummaryTile label="Total cycles made" value={`${totals.cycles}`} />
      </div>
      <p className="account-support-copy">Totals include your cloud saves. The streak counts this device only.</p>
    </CardContent>
  </Card>
);

const NO_CLOUD_CYCLES: CloudCycleMetadata[] = [];

/** The device's forecasts for the signed-in account; none without a user. */
const deviceForecastsFor = (userId: string | undefined, savedCycles: SavedCycle[]): AccountForecast[] => (
  userId ? readDeviceForecasts(userId, savedCycles) : []
);

/** Records the cloud forecasts seen now and returns every sighting; none without a user. */
const sightingsFor = (userId: string | undefined, forecasts: AccountForecast[]): CloudSighting[] => (
  userId ? recordCloudSightings(userId, forecasts) : []
);

/** The device's own lifetime counters, or its saved cycles when those are missing. */
const deviceLifetimeBase = (lifetime: LifetimeCycleStats | undefined, savedCycles: SavedCycle[]): AccountLifetimeTotals => (
  lifetime
    ? { forecasts: lifetime.totalForecastsMade, cycles: lifetime.totalCyclesMade }
    : { forecasts: savedCycles.reduce((total, cycle) => total + cycle.stats.forecastDays, 0), cycles: savedCycles.length }
);

/** Counts the saves that exist now; the lifetime metric misses saves made before it was recorded. */
const CloudSavesTile: React.FC<{ cycles: CloudCycleMetadata[]; loading: boolean; error: string | null }> = ({ cycles, loading, error }) => {
  let value = `${cycles.length}`;
  if (loading) value = "Loading...";
  else if (error && cycles.length === 0) value = "Unavailable";
  return <SummaryTile label="Cloud saves" value={value} />;
};

/** Account totals across the top, then the main column (children) beside plan and deletion. */
export const AccountMetrics: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { metrics, loading, error } = useUserMetrics();
  const { premiumActive } = useEntitlement();
  const { user } = useAuth();
  const cloud = useCloudCycles();
  const savedCycles = useSelector((state: RootState) => state.forecast.savedCycles);
  const activeSavedCycles = useSelector(selectSavedCyclesForActiveWorkspace);
  const forecastCycle = useSelector(selectForecastCycle);
  const workspaceId = useSelector((state: RootState) => state.forecast.workspaceId);
  const lifetimeStats = useSelector((state: RootState) => state.forecast.lifetimeCycleStats);
  const cloudCycles = premiumActive ? cloud.cycles : NO_CLOUD_CYCLES;
  const userId = user?.uid;
  const deviceForecasts = useMemo(() => deviceForecastsFor(userId, savedCycles), [userId, savedCycles]);
  const liveCloud = useMemo(() => cloudForecasts(cloudCycles), [cloudCycles]);
  const history = useMemo(() => combineAccountForecasts(deviceForecasts, liveCloud), [deviceForecasts, liveCloud]);
  const totals = useMemo<AccountLifetimeTotals>(() => combineLifetimeTotals({
    base: deviceLifetimeBase(lifetimeStats, savedCycles),
    openForecast: {
      key: forecastKey(resolveForecastWorkspaceId(workspaceId), forecastCycle.cycleDate),
      forecastDays: countForecastMetrics(forecastCycle).forecastDays,
    },
    deviceKeys: new Set(deviceForecasts.map((forecast) => forecast.key)),
    sightings: sightingsFor(userId, liveCloud),
  }), [userId, liveCloud, lifetimeStats, savedCycles, workspaceId, forecastCycle, deviceForecasts]);
  const streak = useMemo(
    () => computeHomeStats(forecastCycle, activeSavedCycles, lifetimeStats).forecastStreak,
    [forecastCycle, activeSavedCycles, lifetimeStats],
  );
  const show = (value: number) => (loading ? "Loading..." : `${value}`);

  return (
    <>
      <section className="account-dash-totals" aria-label="Account totals">
        <SummaryTile label="Active day streak" value={show(metrics.activeDayStreak)} />
        <SummaryTile label="Total active days" value={show(metrics.totalActiveDays)} />
        <SummaryTile label="Forecast saves" value={show(metrics.cyclesCreated)} />
        <CloudSavesTile cycles={cloud.cycles} loading={cloud.loading} error={cloud.error} />
        <SummaryTile label="Discussions saved" value={show(metrics.discussionsWritten)} />
        <SummaryTile label="Verification runs" value={show(metrics.verificationSessionsRun)} />
      </section>
      {error ? <p className="account-support-copy">{error}</p> : null}

      <div className="account-signed-grid">
        <div className="account-main-stack">
          <TotalsCard
            lastActive={loading ? "Loading..." : formatLastActiveDate(metrics.lastActiveDate)}
            totals={totals}
            streak={streak}
          />
          <AccountActivityCard history={history} includesCloud={premiumActive} />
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
