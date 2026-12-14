/**
 * Winter forecast workspace page: the route host for Forecast > Winter. It owns
 * only the page frame; the workspace shell and its map live in the Winter components.
 */
import type { FC } from 'react';
import { WinterWorkspace } from '../components/Winter/WinterWorkspace';

/** Renders the Winter workspace inside the full-height page frame. */
export const WinterPage: FC = () => (
  <div className="winter-page" data-testid="winter-page">
    <WinterWorkspace />
  </div>
);

export default WinterPage;
