import { json, readLimitedBody } from './beta-worker-utils.mjs';
import { RATE_LIMIT_BINDINGS, clientIpKey, isRateLimited, rateLimitedResponse } from './beta-worker-rate-limit.mjs';
import { LINK_ID, NO_INDEX, unavailable } from './share-link-responses.mjs';
import { isAdminUser } from './beta-admin-metrics.mjs';
import { isWriteFreezeEnabled, writeFreezeResponse } from './write-freeze.mjs';

async function readReason(request) {
  // A JSON-escaped supplementary character uses up to twelve bytes.
  const bytes = await readLimitedBody(request, 12 * 1024);
  if (!bytes) return null;
  try {
    const { reason } = JSON.parse(new TextDecoder().decode(bytes));
    return typeof reason === 'string' ? reason.trim() : null;
  } catch {
    return null;
  }
}

export async function reportShareLink(request, env, id) {
  if (isWriteFreezeEnabled(env)) return writeFreezeResponse();
  if (await isRateLimited(env, RATE_LIMIT_BINDINGS.shareLinkReport, clientIpKey(request))) {
    return rateLimitedResponse('Too many reports. Please try again later.');
  }
  if (!LINK_ID.test(id)) return unavailable();
  const reason = await readReason(request);
  if (!reason || Array.from(reason).length > 1000) {
    return json({ error: 'Enter a report reason of up to 1000 characters.' }, 400);
  }
  const now = new Date().toISOString();
  const { meta } = await env.DB.prepare(`
    INSERT INTO share_link_reports (share_link_id, reason, created_at)
    SELECT id, ?, ? FROM share_links WHERE id = ? AND disabled_at IS NULL AND expires_at > ?
  `).bind(reason, now, id, now).run();
  return meta.changes ? json({ reported: true }, 202, NO_INDEX) : unavailable();
}

export async function disableShareLink(request, env, user) {
  if (!isAdminUser(env, user)) return json({ error: 'Admin access denied.' }, 403);
  let body;
  const bytes = await readLimitedBody(request, 4 * 1024);
  if (bytes === null) return json({ error: 'Request body is too large.' }, 413);
  try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (typeof body?.id !== 'string' || !LINK_ID.test(body.id)) return json({ error: 'Invalid link ID.' }, 400);
  const { meta } = await env.DB.prepare('UPDATE share_links SET disabled_at = ? WHERE id = ? AND disabled_at IS NULL').bind(new Date().toISOString(), body.id).run();
  return meta.changes ? json({ disabled: true }) : unavailable();
}
