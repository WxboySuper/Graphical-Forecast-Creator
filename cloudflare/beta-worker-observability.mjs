import { json, readLimitedBody } from './beta-worker-utils.mjs';
import { RATE_LIMIT_BINDINGS, isRateLimited, rateLimitedResponse } from './beta-worker-rate-limit.mjs';
import { parseSentryDsn, parseSentryEnvelopeDsn } from './beta-sentry-utils.mjs';
import { edgeCachedHealth, healthJson, inspectAppAssets } from './health-checks.mjs';
import {
  formatSentryMessage,
  isUnsafeSentryCode,
  isUnsafeSentryTypeName,
  scrubLogText,
} from './log-scrub.mjs';

const MAX_SENTRY_ENVELOPE_BYTES = 100 * 1024;

/**
 * Checks the beta Worker's D1 tables with one read and a zero-row write probe.
 *
 * @param {Request} request The incoming health request.
 * @param {object} env The Worker environment holding the D1 binding.
 * @returns {Promise<Response>} 200 when D1 answers, otherwise a named 503 with a short cache lifetime.
 */
export function handleHealthCheck(request, env) {
  return edgeCachedHealth(request, async () => {
    try {
      if (!env.DB) throw new Error('unavailable');
      await env.DB.prepare(`SELECT (SELECT 1 FROM users LIMIT 1) AS users,
        (SELECT 1 FROM user_settings LIMIT 1) AS settings, (SELECT 1 FROM user_entitlements LIMIT 1) AS entitlements,
        (SELECT 1 FROM user_metrics LIMIT 1) AS metrics, (SELECT 1 FROM cloud_cycles LIMIT 1) AS cloud_cycles,
        (SELECT 1 FROM workflow_awareness LIMIT 1) AS awareness, (SELECT 1 FROM custom_products LIMIT 1) AS products,
        (SELECT 1 FROM user_records LIMIT 1) AS records, (SELECT 1 FROM stripe_events LIMIT 1) AS stripe_events`).first();
      await env.DB.prepare('DELETE FROM stripe_events WHERE 0').run();
      return healthJson(true);
    } catch {
      return healthJson(false, ['beta.d1'], 5);
    }
  }, 'beta-d1');
}

/**
 * Checks the beta app shell and every referenced first-party bundle through the existing asset binding.
 *
 * @param {Request} request The incoming health request.
 * @param {object} env The Worker environment holding the assets binding.
 * @returns {Promise<Response>} 200 from the shared health contract, or a named 503.
 */
export function handleAppHealthCheck(request, env) {
  return edgeCachedHealth(request, async () => {
    const failing = await inspectAppAssets(request, env, { marker: 'graphical forecast creator', rootId: 'root' });
    return healthJson(failing.length === 0, failing);
  }, 'app-assets');
}

export async function handleSentryTunnel(request, env) {
  // Keyed by client address, as the VPS tunnel keys by req.ip. The client is unauthenticated, so the address is the only key.
  const clientKey = request.headers.get('cf-connecting-ip') || 'unknown-client';
  if (await isRateLimited(env, RATE_LIMIT_BINDINGS.sentryTunnel, clientKey)) {
    return rateLimitedResponse('Too many Sentry envelopes right now. Please wait a moment and try again.');
  }
  const envelopeResult = await readSentryTunnelBody(request);
  if (envelopeResult.response) return envelopeResult.response;
  const target = getSentryEnvelopeTarget(env, envelopeResult.envelope);
  if (target.response) return target.response;
  return postSentryEnvelope(target, envelopeResult.envelope);
}

async function readSentryTunnelBody(request) {
  const declaredSize = Number(request.headers.get('Content-Length') || 0);
  if (declaredSize > MAX_SENTRY_ENVELOPE_BYTES) return { response: json({ error: 'Sentry envelope is too large.' }, 413) };
  const envelope = await readLimitedBody(request, MAX_SENTRY_ENVELOPE_BYTES);
  if (!envelope) return { response: json({ error: 'Sentry envelope is too large.' }, 413) };
  if (!envelope.length) return { response: json({ error: 'Invalid Sentry envelope.' }, 400) };
  return { envelope };
}

function getSentryEnvelopeTarget(env, envelope) {
  const configured = parseSentryDsn(env.SENTRY_BROWSER_DSN || env.SENTRY_DSN);
  const incoming = parseSentryEnvelopeDsn(envelope);
  if (!configured || !incoming) return { response: json({ error: 'Invalid Sentry envelope.' }, 400) };
  if (configured.host !== incoming.host || configured.projectId !== incoming.projectId) return { response: json({ error: 'Invalid Sentry envelope.' }, 400) };
  return { host: configured.host, projectId: configured.projectId };
}

function sentryForwardError(error) {
  const aborted = error?.name === 'AbortError';
  return json({ error: aborted ? 'Sentry is temporarily unavailable.' : 'Unable to forward Sentry envelope.' }, aborted ? 504 : 502);
}

const SENTRY_CLIENT_NAME = 'gfc-beta-worker';
const SENTRY_CLIENT_VERSION = '1.0.0';
const SENTRY_REPORTER_TIMEOUT_MS = 2_000;
/** Scrubs secrets and identifiers from text before it is logged or reported. */
export const scrubBetaWorkerText = scrubLogText;

/** Returns a safe exception type name, falling back to Error. */
function sentryExceptionType(error) {
  const name = error?.name;
  if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(name)) return 'Error';
  if (isUnsafeSentryTypeName(name)) return 'Error';
  return name;
}

/** Returns the error code only when it looks like a named code, never an identifier. */
function sentryErrorCode(error) {
  const code = error?.code;
  if (typeof code !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(code)) return null;
  if (/^[0-9]+$/.test(code)) return null;
  if (isUnsafeSentryCode(code)) return null;
  return code;
}

/** Returns the scrubbed source tag, falling back to unknown-error. */
function sentrySourceTag(source) {
  return scrubBetaWorkerText(source || 'unknown-error').slice(0, 64) || 'unknown-error';
}

/** Returns a trimmed, length-capped env string, or null when unset or blank. */
function trimmedEnvValue(env, key, maxLength) {
  const value = env?.[key];
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, maxLength) : null;
}

/** Builds the smallest Sentry event the Worker reports: a scrubbed exception and fixed tags, with no request or user data. */
function buildSentryEvent({ env, error, source, eventId, fingerprint }) {
  const message = formatSentryMessage(error) || 'Unknown error';
  const type = error instanceof Error ? sentryExceptionType(error) : 'Error';
  const code = sentryErrorCode(error);
  const environment = trimmedEnvValue(env, 'SENTRY_ENVIRONMENT', 64) || 'beta';
  const release = trimmedEnvValue(env, 'SENTRY_RELEASE', 128);
  return {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: 'other',
    level: 'error',
    ...(Array.isArray(fingerprint) ? { fingerprint } : {}),
    environment,
    ...(release ? { release } : {}),
    logger: SENTRY_CLIENT_NAME,
    tags: { service: SENTRY_CLIENT_NAME, source: sentrySourceTag(source), ...(code ? { code } : {}) },
    contexts: { runtime: { name: 'cloudflare-workers' } },
    exception: { values: [{ type, value: message }] },
  };
}

/** Picks the first parseable hosted DSN with a public key from SENTRY_DSN, then SENTRY_BROWSER_DSN. */
function getSentryServerTarget(env) {
  const candidates = [env?.SENTRY_DSN, env?.SENTRY_BROWSER_DSN].filter((value) => typeof value === 'string' && value.trim());
  for (const value of candidates) {
    const parsed = parseSentryDsn(value);
    if (parsed?.publicKey) return { target: parsed };
  }
  return null;
}

/**
 * Reports one Worker failure to Sentry with a direct envelope POST.
 * Sends only the scrubbed exception, an optional safe code, and fixed tags.
 * No request body, headers, cookies, emails, or user identifiers are included.
 * Returns false when Sentry is unconfigured or delivery fails. Never throws.
 */
export async function captureBetaWorkerError(env, error, source, fingerprint) {
  try {
    const configured = getSentryServerTarget(env);
    if (!configured) return false;
    const { target } = configured;
    const eventId = crypto.randomUUID().replace(/-/g, '');
    const payload = JSON.stringify(buildSentryEvent({ env, error, source, eventId, fingerprint }));
    const sanitizedDsn = `https://${target.publicKey}@${target.host}/${target.projectId}`;
    const header = JSON.stringify({
      event_id: eventId, dsn: sanitizedDsn, sent_at: new Date().toISOString(),
      sdk: { name: SENTRY_CLIENT_NAME, version: SENTRY_CLIENT_VERSION },
    });
    const itemHeader = JSON.stringify({ type: 'event', length: new TextEncoder().encode(payload).length });
    const headers = {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=${SENTRY_CLIENT_NAME}/${SENTRY_CLIENT_VERSION}, sentry_key=${target.publicKey}`,
    };
    const response = await fetch(`https://${target.host}/api/${target.projectId}/envelope/`, {
      method: 'POST', headers, body: `${header}\n${itemHeader}\n${payload}`,
      signal: AbortSignal.timeout(SENTRY_REPORTER_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Reports low-cardinality API request measurements. Every API request is sent so Sentry can calculate rates and p95.
 * routeTags comes from betaApiRouteTags: a route pattern and a health_check flag, never a raw path or query string.
 */
export async function captureBetaWorkerRequest(env, status, durationMs, routeTags = {}) {
  try {
    const configured = getSentryServerTarget(env);
    if (!configured) return false;
    const { target } = configured;
    const eventId = crypto.randomUUID().replace(/-/g, '');
    const now = Date.now() / 1000;
    const route = typeof routeTags.route === 'string' ? routeTags.route : 'unknown';
    const healthCheck = routeTags.health_check === 'yes' ? 'yes' : 'no';
    const event = { event_id: eventId, timestamp: now, start_timestamp: now - durationMs / 1000, platform: 'other', transaction: 'Worker API request', type: 'transaction', contexts: { trace: { trace_id: crypto.randomUUID().replace(/-/g, ''), span_id: crypto.randomUUID().replace(/-/g, '').slice(0, 16), op: 'http.server', status_code: status >= 500 ? 'internal_error' : 'ok' } }, spans: [], measurements: { 'http.response.status_code': { value: status }, 'http.server.duration': { value: durationMs, unit: 'millisecond' } }, tags: { service: SENTRY_CLIENT_NAME, status_class: `${Math.floor(status / 100)}xx`, route, health_check: healthCheck } };
    const payload = JSON.stringify(event);
    const dsn = `https://${target.publicKey}@${target.host}/${target.projectId}`;
    const envelope = `${JSON.stringify({ event_id: eventId, dsn })}\n${JSON.stringify({ type: 'transaction', length: new TextEncoder().encode(payload).length })}\n${payload}`;
    const response = await fetch(`https://${target.host}/api/${target.projectId}/envelope/`, { method: 'POST', headers: { 'Content-Type': 'application/x-sentry-envelope' }, body: envelope, signal: AbortSignal.timeout(SENTRY_REPORTER_TIMEOUT_MS) });
    return response.ok;
  } catch { return false; }
}

async function postSentryEnvelope(target, envelope) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetch(`https://${target.host}/api/${target.projectId}/envelope/`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-sentry-envelope' }, body: envelope, signal: controller.signal,
    });
    return new Response(null, { status: response.status, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return sentryForwardError(error);
  } finally { clearTimeout(timeout); }
}
