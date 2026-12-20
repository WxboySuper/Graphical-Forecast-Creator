/**
 * Client-side kill switch for Auto-TSTM.
 *
 * Off means the client may fetch cached SPC REFS (`refsct`) guidance. It does
 * not enable a deployment by itself. Beta serves that guidance from R2 through
 * the beta Worker and reports `TSTM_GENERATION_ENABLED` as available only when
 * its deployment switch and bucket binding are present. Production still runs
 * the VPS API with `TSTM_GENERATION_ENABLED=false` (see
 * `deploy/production-deployment-config.json`, which extends
 * `deploy/common-deployment-config.json`), so a production build from this
 * code still hides the panel behind the capability gate and answers latest
 * requests with the standard disabled response. Setting this back to `true`
 * stops the client from fetching or showing the panel on every build.
 */
export const AUTO_TSTM_DISABLED = false;

export const AUTO_TSTM_DISABLED_MESSAGE =
  'Auto-TSTM is unavailable on this deployment right now. Cached guidance is published on a schedule, so please check back later.';
