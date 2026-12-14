/**
 * Winter forecast workspace page: the route host for Forecast > Winter. It owns
 * only the page frame; the Winter shell lives in the Winter components.
 */
import type { FC } from 'react';
import { WinterWorkspace } from '../components/Winter/WinterWorkspace';

/** Renders the Winter workspace shell inside the page frame. */
export const WinterPage: FC = () => (
  <div data-testid="winter-page" className="mesoscale-page">
    <WinterWorkspace />
  </div>
);

export default WinterPage;
