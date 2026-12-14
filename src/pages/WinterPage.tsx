/**
 * Winter forecast workspace page: the route host for Forecast > Winter. It
 * owns only the page frame and the on-device Winter session. The Winter
 * shell lives in the Winter components.
 */
import type { FC } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { WinterWorkspace } from '../components/Winter/WinterWorkspace';
import { useWinterAutoSave } from '../hooks/useWinterAutoSave';

/** Renders the Winter workspace shell and restores the saved Winter session on this device. */
export const WinterPage: FC = () => {
  const { user, status } = useAuth();
  // The route renders this page directly, so it owns restoring and saving the
  // on-device Winter session. Restore waits for auth so a signed-in user
  // never briefly sees the anonymous session while auth resolves.
  useWinterAutoSave(user?.uid, status !== 'loading');
  return (
    <div data-testid="winter-page">
      <WinterWorkspace />
    </div>
  );
};

export default WinterPage;
