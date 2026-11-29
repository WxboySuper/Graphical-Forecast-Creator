import React, { useEffect } from 'react';
import { syncSentryUserIdentity } from '../instrument';
import { useAuth } from './AuthProvider';

/** Keeps Sentry user scope aligned with the active auth session (all auth backends). */
export const SentryAuthUserSync: React.FC = () => {
  const { user } = useAuth();

  useEffect(() => {
    void syncSentryUserIdentity(user?.uid ?? null);
  }, [user?.uid]);

  return null;
};