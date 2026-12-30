import { json } from '../feedback/response.mjs';
import { parseJson, requestError } from './http.mjs';
import { takeRateToken } from './rate-limit.mjs';

export const ALLOWED_EVENTS = Object.freeze([
  'page_view', 'forecast_created', 'first_shape_drawn', 'forecast_exported', 'forecast_shared', 'forecast_saved_cloud',
  'mesoscale_layer_opened', 'mesoscale_workspace_opened', 'winter_workspace_opened',
  'winter_cloud_saved', 'winter_cloud_opened',
  'winter_window_created', 'winter_area_drawn', 'winter_exported', 'winter_sample_loaded', 'winter_layout_used',
  'winter_window_updated', 'winter_window_deleted', 'winter_timeline_updated', 'winter_timeline_deleted',
  'verification_used', 'map_layer_changed', 'premium_feature_used', 'error_shown',
  'autosave_conflict_shown', 'autosave_conflict_resolved',
  'year_in_forecasting_opened', 'year_in_forecasting_last_scene_reached', 'year_in_forecasting_guess',
  'year_in_forecasting_voice_switched', 'year_in_forecasting_card_downloaded',
  'share_link_created', 'share_link_revoked', 'share_link_cap_reached',
  'share_link_opened', 'share_link_unavailable',
  'desktop_launch', 'account_activity_viewed',
]);

// Mirrors ClientPlatform in src/desktop/desktopBridge.ts. A missing marker means the browser.
export const CLIENT_PLATFORMS = Object.freeze(['web', 'desktop-windows', 'desktop-linux', 'desktop-mac', 'desktop-other']);

export const validDetail = (value) => typeof value === 'string' && value.length <= 80 && /^[A-Za-z0-9 _:./-]*$/.test(value);
export const validVersion = (value) => typeof value === 'string' && value.length <= 40 && /^\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9.-]+)?$/.test(value);

const EVENT_KEYS = new Set(['event', 'detail', 'version']);
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasOnlyEventKeys = (body) => Object.keys(body).every((key) => EVENT_KEYS.has(key));
const hasValidDetail = (body) => body.detail === undefined || validDetail(body.detail);
const hasValidName = (body) => ALLOWED_EVENTS.includes(body.event) && validVersion(body.version);

export function validateEvent(body) {
  if (!isPlainObject(body) || !hasOnlyEventKeys(body)) return null;
  if (!hasValidName(body) || !hasValidDetail(body)) return null;
  return { event: body.event, detail: body.detail ?? '', version: body.version };
}

/**
 * Reads the `platform` query marker. Returns null for a value outside CLIENT_PLATFORMS. The query string is
 * not part of the body check, so a Worker that predates the marker still accepts the same request.
 */
export function readClientPlatform(request) {
  const platform = new URL(request.url).searchParams.get('platform');
  if (platform === null) return 'web';
  return CLIENT_PLATFORMS.includes(platform) ? platform : null;
}

export async function countEvent(request, env, headers) {
  const err = requestError(request, headers);
  if (err) return err;
  if (!env.TELEMETRY_EVENTS) return json({ error: 'Telemetry unavailable' }, 503, headers);
  if (!(await takeRateToken(request, env))) return json({ error: 'Rate limit exceeded' }, 429, { ...headers, 'retry-after': '60' });
  const parsed = await parseJson(request, headers);
  if (parsed.response) return parsed.response;
  const accepted = validateEvent(parsed.body);
  if (!accepted) return json({ error: 'Invalid event' }, 400, headers);
  const platform = readClientPlatform(request);
  if (!platform) return json({ error: 'Invalid platform' }, 400, headers);
  env.TELEMETRY_EVENTS.writeDataPoint({
    blobs: [accepted.event, accepted.detail, accepted.version, request.cf?.country ?? 'XX', platform],
    doubles: [1],
  });
  return new Response(null, { status: 204, headers });
}
