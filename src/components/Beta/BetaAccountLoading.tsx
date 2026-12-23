import React, { useEffect, useState } from 'react';
import { Button } from '../ui/button';

const SLOW_AFTER_MS = 15_000;

/** Waits for Clerk, and says so with a retry when it takes too long, so the page never spins without an exit. */
const BetaAccountLoading: React.FC = () => {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="mx-auto max-w-xl rounded-xl border bg-card p-8 text-center text-muted-foreground">
      <p role="status">Loading your beta account…</p>
      {slow ? (
        <>
          <p role="alert" className="mt-3">
            This is taking longer than it should. Check your connection, then try again. Your forecasts are not affected.
          </p>
          <Button type="button" className="mt-4" onClick={() => window.location.reload()}>Try again</Button>
        </>
      ) : null}
    </div>
  );
};

export default BetaAccountLoading;
