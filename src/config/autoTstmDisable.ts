/**
 * Client-side kill switch for Auto-TSTM.
 *
 * The server generator now reads the SPC REFS calibrated thunder product
 * (``refsct``, the HREFCT replacement), but the feature stays off until the
 * maintainer re-enables it. Re-enabling takes all of: set this flag to
 * ``false``, set ``TSTM_GENERATION_ENABLED`` and ``TSTM_INGESTION_ENABLED``
 * to ``"true"`` in the deployment config, and confirm the hosting path in
 * #1912. Keeping the flag on is inert-safe: even if a server switch flips
 * early, the client still will not fetch or show the panel.
 */
export const AUTO_TSTM_DISABLED = true;

export const AUTO_TSTM_DISABLED_MESSAGE =
  'Auto-TSTM / automatic thunderstorm guidance is temporarily disabled. The generator now uses the SPC REFS calibrated thunder product, but this deployment has not re-enabled Auto-TSTM yet.';
