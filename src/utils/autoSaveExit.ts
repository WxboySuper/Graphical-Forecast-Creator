/**
 * Lets a page hand text it has not published yet to the forecast before the exit autosave runs.
 * Window listener order cannot be relied on for this, so the autosave flush runs these itself.
 */
import { flushSync } from 'react-dom';

const exitPublishers = new Set<() => void>();

/** Registers work to publish when the page is closing. Returns its unregister function. */
export const registerExitPublisher = (publish: () => void): (() => void) => {
  exitPublishers.add(publish);
  return () => {
    exitPublishers.delete(publish);
  };
};

/** Publishes all pending work, rendering each update before returning. */
export const runExitPublishers = (): void => {
  exitPublishers.forEach((publish) => flushSync(publish));
};
