/** Tells an account with no moved data why it starts empty. It can be closed, per account and device. */
import React, { useState } from 'react';
import { Info, X } from 'lucide-react';

const storageKey = (userId: string) => `gfc.migrationNoticeDismissed.${userId}`;

/** Reads the stored choice. Blocked storage only means the notice shows again. */
const wasDismissed = (userId: string): boolean => {
  try {
    return window.localStorage.getItem(storageKey(userId)) === 'true';
  } catch {
    return false;
  }
};

export const MigrationNotice: React.FC<{ message: string; userId: string }> = ({ message, userId }) => {
  const [dismissed, setDismissed] = useState(() => wasDismissed(userId));
  if (dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(storageKey(userId), 'true');
    } catch {
      /* The notice stays closed for this visit. */
    }
  };

  return (
    <div className="account-migration-notice" role="status">
      <Info className="h-5 w-5" aria-hidden="true" />
      <p>{message}</p>
      <button type="button" aria-label="Dismiss notice" onClick={dismiss}>
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
};
