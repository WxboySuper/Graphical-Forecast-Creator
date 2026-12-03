/* Dismissible, time-limited GFC 2.2 announcement shared by every marketing page. */
(() => {
  const banner = document.getElementById('launchBanner');
  if (!banner?.dataset.id) return;

  const id = banner.dataset.id;
  const expiresAt = Date.parse(banner.dataset.expires || '');
  const root = document.documentElement;
  const dismissalKey = `gfc-banner-dismissed:${id}`;
  let dismissed = false;
  let expiryTimeout = null;
  try { dismissed = localStorage.getItem(dismissalKey) === '1'; } catch { /* storage unavailable */ }

  const observer = 'ResizeObserver' in window ? new ResizeObserver(() => {
    root.style.setProperty('--launch-banner-height', `${banner.hidden ? 0 : banner.offsetHeight}px`);
  }) : null;
  /** Keeps the sticky navigation below the visible announcement. */
  const updateBannerOffset = () => root.style.setProperty('--launch-banner-height', `${banner.hidden ? 0 : banner.offsetHeight}px`);
  /** Hides the notice and releases its resize and expiry listeners. */
  const hideBanner = () => {
    if (banner.hidden) return;
    banner.hidden = true;
    updateBannerOffset();
    observer?.disconnect();
    if (expiryTimeout) window.clearTimeout(expiryTimeout);
  };
  /** Re-arms long expiry delays until the configured timestamp is reached. */
  const scheduleExpiry = () => {
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      hideBanner();
      return;
    }
    expiryTimeout = window.setTimeout(scheduleExpiry, Math.min(2_147_483_647, remaining));
  };

  if (Number.isFinite(expiresAt) && Date.now() < expiresAt && !dismissed) {
    banner.hidden = false;
    updateBannerOffset();
    observer?.observe(banner);
    scheduleExpiry();
  }

  banner.querySelector('button')?.addEventListener('click', () => {
    hideBanner();
    try { localStorage.setItem(dismissalKey, '1'); } catch { /* storage unavailable */ }
  });
})();
