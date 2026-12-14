/**
 * Winter forecast workspace page: the route host for Forecast > Winter. It owns
 * the full-height page frame; the Winter workspace lives in the Winter components.
 */
import type { FC } from 'react';
import { WinterWorkspace } from '../components/Winter/WinterWorkspace';

/** Renders the Winter workspace inside the page frame below the app header. */
export const WinterPage: FC = () => (
  <div className="winter-page" data-testid="winter-page">
    <WinterWorkspace />
  </div>
);

export default WinterPage;
