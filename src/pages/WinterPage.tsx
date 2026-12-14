/**
 * Winter forecast workspace page: the route host for Forecast > Winter. It owns
 * only the page frame; the Winter shell lives in the Winter components.
 */
import type { FC } from 'react';
import { WinterWorkspace } from '../components/Winter/WinterWorkspace';
import '../components/Winter/Winter.css';

/** Renders the Winter workspace shell inside the page frame. */
export const WinterPage: FC = () => (
  <div className="winter-page" data-testid="winter-page">
    <WinterWorkspace />
  </div>
);

export default WinterPage;
