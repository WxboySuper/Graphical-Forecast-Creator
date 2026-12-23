import { useEffect, useState } from 'react';
import { AlertBannerLink } from './AlertBannerLink';
import { useAlertBanner } from './useAlertBanner';
import { isAlertBannerScheduleActive } from './alertBannerConfig';
import { useAlertBannerSchedule } from './useAlertBannerSchedule';
import './AlertBanner.css';

interface AlertBannerProps {
  configPath?: string;
}

/** Loads static JSON banner config and renders a site-wide alert when enabled and in schedule. */
export function AlertBanner({ configPath = '/alert-banner.json' }: AlertBannerProps) {
  const { config, dismissed, dismiss } = useAlertBanner(configPath);
  const nowMs = useAlertBannerSchedule(config);
  // State, not a ref: the banner mounts only after its config loads.
  const [banner, setBanner] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!banner) return;

    const publishHeight = () => {
      document.documentElement.style.setProperty('--alert-banner-height', `${banner.getBoundingClientRect().height}px`);
    };
    publishHeight();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publishHeight);
    observer?.observe(banner);
    return () => {
      observer?.disconnect();
      document.documentElement.style.setProperty('--alert-banner-height', '0px');
    };
  }, [banner]);

  if (!isAlertBannerScheduleActive(config, nowMs) || dismissed) {
    return null;
  }

  const linkUrl = config.linkUrl?.trim();
  const linkLabel = config.linkLabel?.trim() || 'Learn more';

  return (
    <div ref={setBanner} className={`alert-banner alert-banner--${config.type}`} role="status" aria-live="polite">
      <div className="alert-banner__content">
        <span className="alert-banner__message">{config.message}</span>
        {linkUrl ? <AlertBannerLink linkUrl={linkUrl} linkLabel={linkLabel} /> : null}
      </div>
      {config.dismissible ? (
        <button className="alert-banner__close" onClick={dismiss} aria-label="Dismiss alert" type="button">
          &times;
        </button>
      ) : null}
    </div>
  );
}

export default AlertBanner;
