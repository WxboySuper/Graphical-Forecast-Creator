/**
 * Alert banner hook. Loads normalized site-wide banner configuration and exposes dismissal and loading state.
 */
import { useEffect, useState } from 'react';
import {
  DEFAULT_ALERT_BANNER_CONFIG,
  normalizeAlertBannerConfig,
  type AlertBannerConfig,
} from './alertBannerConfig';

/** Loads alert banner JSON from the given public path. */
export function useAlertBanner(configPath: string) {
  const [config, setConfig] = useState<AlertBannerConfig>(DEFAULT_ALERT_BANNER_CONFIG);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    setConfig(DEFAULT_ALERT_BANNER_CONFIG);
    setDismissed(false);

    fetch(configPath)
      .then((response) => {
        if (!response.ok) {
          throw new Error('Banner config unavailable');
        }
        return response.json();
      })
      .then((data: unknown) => {
        if (!active) return;
        const nextConfig = normalizeAlertBannerConfig(data);
        setConfig(nextConfig);
        let wasDismissed = false;
        if (nextConfig.id) {
          try {
            wasDismissed = window.localStorage.getItem(`gfc-banner-dismissed:${nextConfig.id}`) === '1';
          } catch { /* storage unavailable */ }
        }
        setDismissed(wasDismissed);
      })
      .catch(() => {
        if (!active) return;
        setConfig(DEFAULT_ALERT_BANNER_CONFIG);
        setDismissed(false);
      });
    return () => {
      active = false;
    };
  }, [configPath]);

  /** Dismisses this banner and remembers the choice for its unique ID. */
  const dismiss = () => {
    if (config.id) {
      try {
        window.localStorage.setItem(`gfc-banner-dismissed:${config.id}`, '1');
      } catch { /* storage unavailable */ }
    }
    setDismissed(true);
  };

  return { config, dismissed, dismiss };
}
