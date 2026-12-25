import { useCallback, useEffect, useState } from 'react';
import { trackEvent } from '../../lib/telemetry';
import { fetchSharedForecast, type SharedForecastResult } from './shareApi';

/** Loads a share and records only outcomes the product measures. */
export const useSharedForecast = (id: string) => {
  const [result, setResult] = useState<SharedForecastResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    void fetchSharedForecast(id, controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      setResult(next);
      if (next.status === 'ready') trackEvent('share_link_opened');
      if (next.status === 'unavailable') trackEvent('share_link_unavailable');
    });
    return () => controller.abort();
  }, [id, attempt]);

  return { result, retry: useCallback(() => setAttempt((value) => value + 1), []) };
};

/** Keeps search engines off shared pages for as long as one is shown. */
export const useNoIndex = () => {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
};
