/**
 * Winter forecast workspace page: the route host for Forecast > Winter. The
 * page frame is full height, and the route picks the Winter layout component;
 * stage 1 renders the sidebar layout while the core stays layout-independent.
 */
import type { FC } from 'react';
import { WinterSidebarWorkspace } from '../components/Winter/sidebar/WinterSidebarWorkspace';

/** Renders the Winter sidebar layout inside the full-height page frame. */
export const WinterPage: FC = () => (
  <div className="winter-page" data-testid="winter-page" data-winter-layout="sidebar">
    <WinterSidebarWorkspace />
  </div>
);

export default WinterPage;
