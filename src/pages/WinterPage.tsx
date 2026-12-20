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

export type WinterLayout = 'sidebar' | 'bottom';

/** The one layout rule: only `?winterLayout=bottom` selects the bottom layout. */
export const getWinterLayout = (value: string | null): WinterLayout => (value === 'bottom' ? 'bottom' : 'sidebar');

/** Renders the Winter sidebar layout inside the full-height page frame. */
export const WinterPage: FC = () => {
  const { user, status } = useAuth();
  const [searchParams] = useSearchParams();
  const layout = getWinterLayout(searchParams.get('winterLayout'));
  return (
    <div className="winter-page" data-testid="winter-page" data-winter-layout={layout}>
      {layout === 'bottom' ? (
        <WinterBottomWorkspace userId={user?.uid ?? null} authReady={status !== 'loading'} />
      ) : (
        <WinterSidebarWorkspace userId={user?.uid ?? null} authReady={status !== 'loading'} />
      )}
    </div>
  );
};

export default WinterPage;
