/**
 * Winter forecast workspace page: the route host for Forecast > Winter. The
 * page frame is full height, and the route picks the Winter layout component;
 * stage 1 renders the sidebar layout while the core stays layout-independent.
 * It passes the signed-in account scope so Winter drafts stay account-scoped.
 */
import type { FC } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { WinterSidebarWorkspace } from '../components/Winter/sidebar/WinterSidebarWorkspace';
import { WinterBottomWorkspace } from '../components/Winter/bottom/WinterBottomWorkspace';
import { WinterStage3Controls } from '../components/Winter/WinterStage3Controls';
import { readWinterLayoutPreference, writeWinterLayoutPreference } from '../components/Winter/winterLayoutPreference';
import { trackEvent } from '../lib/telemetry/events';

export type WinterLayout = 'sidebar' | 'bottom';

/** URL choice wins; an absent choice uses this device's preference, then sidebar. */
export const getWinterLayout = (value: string | null, stored: WinterLayout | null = null): WinterLayout => {
  if (value === 'bottom' || value === 'sidebar') return value;
  return value === null ? stored ?? 'sidebar' : 'sidebar';
};

/** Renders the Winter sidebar layout inside the full-height page frame. */
export const WinterPage: FC = () => {
  const { user, status } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const explicitLayout = searchParams.get('winterLayout');
  const layout = getWinterLayout(explicitLayout, readWinterLayoutPreference());
  const setLayout = (next: WinterLayout) => {
    writeWinterLayoutPreference(next);
    if (next !== layout) trackEvent('winter_layout_used', next);
    setSearchParams((current) => {
      const updated = new URLSearchParams(current);
      updated.set('winterLayout', next);
      return updated;
    });
  };
  return (
    <div className="winter-page" data-testid="winter-page" data-winter-layout={layout}>
      <WinterStage3Controls layout={layout} onLayoutChange={setLayout} user={user} />
      {layout === 'bottom' ? (
        <WinterBottomWorkspace userId={user?.uid ?? null} authReady={status !== 'loading'} />
      ) : (
        <WinterSidebarWorkspace userId={user?.uid ?? null} authReady={status !== 'loading'} />
      )}
    </div>
  );
};

export default WinterPage;
