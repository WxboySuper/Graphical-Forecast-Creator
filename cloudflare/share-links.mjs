/**
 * Free read-only share links (#2038): create, list and revoke for the signed-in owner, and a public read that
 * needs no account. Every route answers 404 unless the `shareLinks` flag is on for this deployment's target.
 */
import { resolveFlag } from '../server/lib/flags.js';
import { json, readLimitedBody } from './beta-worker-utils.mjs';
import { RATE_LIMIT_BINDINGS, clientIpKey, isRateLimited, rateLimitedResponse } from './beta-worker-rate-limit.mjs';
import { LINK_ID, NO_INDEX, unavailable } from './share-link-responses.mjs';
import { reportShareLink, disableShareLink } from './share-link-reports.mjs';
import { parseShareRequest } from './share-snapshot.mjs';

// Keep the cap and the byte ceiling synchronized with migrations/0009_share_links.sql.
export const MAX_ACTIVE_SHARE_LINKS = 3;
export const MAX_SHARE_SNAPSHOT_BYTES = 750_000;
export const SHARE_LINK_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_REQUEST_BYTES = 800 * 1024;

const FLAG_TARGETS = new Set(['local', 'beta', 'staging', 'production']);
const DISABLE_PATH = '/api/admin/share-links/disable';
const OWNER_ROUTE = /^\/api\/share-links(?:\/([^/]+))?$/;
const PUBLIC_ROUTE = /^\/api\/shares\/([^/]*)$/;
const REPORT_ROUTE = /^\/api\/shares\/([^/]+)\/report$/;
/** An unset or unknown GFC_FLAG_TARGET reads as production, so a misconfigured deployment stays closed. */
const isShareLinksEnabled = (env) =>
  resolveFlag('shareLinks', FLAG_TARGETS.has(env.GFC_FLAG_TARGET) ? env.GFC_FLAG_TARGET : 'production') === true;

export const isShareLinkPath = (path) => OWNER_ROUTE.test(path) || PUBLIC_ROUTE.test(path) || REPORT_ROUTE.test(path) || path === DISABLE_PATH;

const notFound = () => json({ error: 'Not found.' }, 404);
const capReached = () => json({
  error: `You already have ${MAX_ACTIVE_SHARE_LINKS} active share links. Revoke one to create another.`,
  code: 'cap_reached',
}, 409);
const tooLarge = () => json({ error: 'This forecast is too large to share. Choose fewer days.' }, 413);

const allowsMesoscale = (env) => resolveFlag('mesoscaleWorkspace', env.GFC_FLAG_TARGET) === true;

async function readPublicShare(request, env, id) {
  if (await isRateLimited(env, RATE_LIMIT_BINDINGS.shareLinkRead, clientIpKey(request))) {
    return rateLimitedResponse('Too many shared forecast requests right now. Please wait a moment and try again.');
  }
  if (!LINK_ID.test(id)) return unavailable();
  const row = await env.DB.prepare('SELECT display_name, snapshot_json, created_at, expires_at FROM share_links WHERE id = ? AND disabled_at IS NULL AND expires_at > ?')
    .bind(id, new Date().toISOString()).first();
  if (!row) return unavailable();
  const snapshot = JSON.parse(row.snapshot_json);
  if (snapshot.workspaceId === 'mesoscale' && !allowsMesoscale(env)) return unavailable();
  return json({ share: {
    displayName: row.display_name, createdAt: row.created_at, expiresAt: row.expires_at, snapshot,
  } }, 200, NO_INDEX);
}

/**
 * Handles the requests that need no session: every share route while the feature is off, public reads and reports.
 * Returns null for an owner route that still has to be authenticated.
 */
export async function handlePublicShareLinkRequest(request, env, path) {
  if (!isShareLinkPath(path)) return null;
  if (!isShareLinksEnabled(env)) return notFound();
  const read = PUBLIC_ROUTE.exec(path);
  if (read) return request.method === 'GET' ? readPublicShare(request, env, read[1]) : notFound();
  const report = REPORT_ROUTE.exec(path);
  if (!report) return null;
  return request.method === 'POST' ? reportShareLink(request, env, report[1]) : notFound();
}

const linkSummary = (row) => ({
  id: row.id, cycleDate: row.cycle_date, days: JSON.parse(row.days_json), createdAt: row.created_at, expiresAt: row.expires_at,
});

/** 128 random bits as 22 base64url characters. */
const newLinkId = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

async function readShareRequest(request, env) {
  const bytes = await readLimitedBody(request, MAX_REQUEST_BYTES);
  if (bytes === null) return { response: tooLarge() };
  let body = null;
  try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { /* refused below */ }
  const share = parseShareRequest(body, allowsMesoscale(env));
  return share ? { share } : { response: json({ error: 'This forecast could not be shared.' }, 400) };
}

async function createShareLink(request, env, userId) {
  if (await isRateLimited(env, RATE_LIMIT_BINDINGS.shareLinkCreate, userId)) {
    return rateLimitedResponse('Too many share links right now. Please wait a moment and try again.');
  }
  const { share, response } = await readShareRequest(request, env);
  if (response) return response;
  const snapshotJson = JSON.stringify(share.snapshot);
  if (new TextEncoder().encode(snapshotJson).byteLength > MAX_SHARE_SNAPSHOT_BYTES) return tooLarge();

  const now = new Date();
  const row = {
    id: newLinkId(),
    cycle_date: share.snapshot.cycleDate ?? now.toISOString().slice(0, 10),
    days_json: JSON.stringify(share.snapshot.days?.map((item) => item.day) ?? []),
    created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + SHARE_LINK_LIFETIME_MS).toISOString(),
  };
  await env.DB.prepare('DELETE FROM share_links WHERE user_id = ? AND (expires_at <= ? OR disabled_at IS NOT NULL)')
    .bind(userId, row.created_at).run();
  try {
    await env.DB.prepare(`INSERT INTO share_links (id, user_id, display_name, cycle_date, days_json, snapshot_json, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(row.id, userId, share.displayName, row.cycle_date, row.days_json, snapshotJson, row.created_at, row.expires_at).run();
  } catch (error) {
    // The trigger is the cap, so simultaneous requests cannot exceed it.
    if (String(error?.message).includes('share_link_quota_reached')) return capReached();
    throw error;
  }
  return json({ link: linkSummary(row) }, 201);
}

async function listShareLinks(env, userId) {
  const { results } = await env.DB.prepare(`SELECT id, cycle_date, days_json, created_at, expires_at FROM share_links
    WHERE user_id = ? AND disabled_at IS NULL AND expires_at > ? ORDER BY created_at DESC`).bind(userId, new Date().toISOString()).all();
  return json({ links: results.map(linkSummary), limit: MAX_ACTIVE_SHARE_LINKS });
}

async function revokeShareLink(env, userId, id) {
  const { meta } = await env.DB.prepare('DELETE FROM share_links WHERE id = ? AND user_id = ?').bind(id, userId).run();
  return meta.changes ? json({ revoked: true }) : json({ error: 'Share link not found.' }, 404);
}

function handleOwnerRequest(request, env, userId, id) {
  if (id) return request.method === 'DELETE' ? revokeShareLink(env, userId, id) : null;
  if (request.method === 'POST') return createShareLink(request, env, userId);
  if (request.method === 'GET') return listShareLinks(env, userId);
  return null;
}

export function handleShareLinkRoutes({ request, env, path, user }) {
  if (!isShareLinkPath(path)) return null;
  if (!isShareLinksEnabled(env)) return notFound();
  if (path === DISABLE_PATH) {
    return request.method === 'POST' ? disableShareLink(request, env, user) : null;
  }
  const match = OWNER_ROUTE.exec(path);
  return match ? handleOwnerRequest(request, env, user.clerk_id, match[1]) : null;
}

export function purgeExpiredShareLinks(db) {
  return db.prepare("DELETE FROM share_links WHERE expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')").run();
}
