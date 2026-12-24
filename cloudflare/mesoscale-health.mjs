import { healthJson } from './health-checks.mjs';

const OPS_HEARTBEAT_MAX_AGE_MS = 90 * 60 * 1000;
const OPS_HEARTBEAT_PREFIX = 'mesoscale/v1/ops/heartbeats';
const OPS_JOBS = ['scheduler', 'mesoscale-ingest', 'tstm-ingest'];

/**
 * Checks that a credential or stored timestamp is a non-empty string.
 *
 * @param {unknown} value The value to check.
 * @returns {boolean} True when the value is a string with at least one character.
 */
const isNonEmptyString = (value) => typeof value === 'string' && value.length > 0;

/**
 * Compares heartbeat credentials without returning secret material or timing-sensitive string equality.
 *
 * @param {string} left The configured secret.
 * @param {string} right The credential presented by the caller.
 * @returns {Promise<boolean>} True when both digests match.
 */
const timingSafeStringEqual = async (left, right) => {
  if (!isNonEmptyString(left)) return false;
  if (!isNonEmptyString(right)) return false;
  const [leftDigest, rightDigest] = await Promise.all([
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(left)),
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(right)),
  ]);
  const leftBytes = new Uint8Array(leftDigest);
  const rightBytes = new Uint8Array(rightDigest);
  let difference = 0;
  for (let index = 0; index < leftBytes.length; index += 1) difference |= leftBytes[index] ^ rightBytes[index];
  return difference === 0;
};

/**
 * Runs the existing status handler while sanitizing unexpected storage errors.
 *
 * @param {Request} request The incoming health request.
 * @param {object} env The Worker environment.
 * @param {number} now Current time in milliseconds.
 * @param {Function} statusResponse The existing public status handler.
 * @returns {Promise<Response|null>} The status response, or null when it throws.
 */
const readStatus = async (request, env, now, statusResponse) => {
  try {
    // Strip conditional headers so a revalidating health poll cannot receive a bodyless 304.
    const headers = new Headers(request.headers);
    headers.delete('If-None-Match');
    headers.delete('If-Modified-Since');
    const probeRequest = new Request(request.url, { method: request.method, headers });
    return await statusResponse(probeRequest, env, now);
  } catch {
    return null;
  }
};

/**
 * Names one status model for failure labels, falling back when the entry carries no usable id.
 *
 * @param {object} model One model entry from the public status payload.
 * @returns {string} The model id, or `unknown` for malformed entries.
 */
const modelIdOf = (model) => {
  if (typeof model?.modelId !== 'string') return 'unknown';
  if (!model.modelId) return 'unknown';
  return model.modelId;
};

/**
 * Names the quality failure for one model whose latest record is not complete.
 *
 * @param {object} model One model entry from the public status payload.
 * @returns {string|null} The named failure, or null when the model is complete.
 */
const qualityFailure = (model) => {
  if (!model || typeof model !== 'object') return 'mesoscale.status_unavailable';
  if (model.health === 'complete') return null;
  return `mesoscale.${modelIdOf(model)}.quality`;
};

/**
 * Names the freshness failure for one stale model.
 *
 * @param {object} model One model entry from the public status payload.
 * @returns {string|null} The named failure, or null when the model is fresh.
 */
const staleFailure = (model) => {
  if (!model || typeof model !== 'object') return null;
  if (model.stale) return `mesoscale.${modelIdOf(model)}.stale`;
  if (model.ageMinutes === null) return `mesoscale.${modelIdOf(model)}.stale`;
  return null;
};

/**
 * Collects the named failures for one model entry.
 *
 * @param {object} model One model entry from the public status payload.
 * @returns {string[]} The quality and freshness failures for the model.
 */
const modelFailures = (model) => [qualityFailure(model), staleFailure(model)].filter(Boolean);

/**
 * Extracts model-level failures from a parsed public status response.
 *
 * @param {Response|null} response The status response, or null when it threw.
 * @param {object|null} payload The parsed status payload.
 * @returns {string[]} The named failures across every model.
 */
const statusFailures = (response, payload) => {
  if (!response) return ['mesoscale.status_unavailable'];
  if (response.status !== 200) return ['mesoscale.status_unavailable'];
  if (!Array.isArray(payload?.models)) return ['mesoscale.status_unavailable'];
  return payload.models.flatMap(modelFailures);
};

/**
 * True when every failure is a model that has data with a known age that is simply too old.
 *
 * @param {object|null} payload The parsed status payload.
 * @param {string[]} failing The named failures.
 * @returns {boolean} False when anything is missing, unreadable, or incomplete.
 */
const isLateOnly = (payload, failing) => failing.every((name) => name.endsWith('.stale'))
  && payload.models.every((model) => Number.isFinite(model?.ageMinutes));

/**
 * Reuses the public status response. Incomplete or unreadable models are a named 503 failure; data that is
 * only late stays 200 with a stale marker, so monitors show it as degraded rather than down.
 *
 * @param {Request} request The incoming health request.
 * @param {object} env The Worker environment.
 * @param {number} now Current time in milliseconds.
 * @param {Function} statusResponse The existing public status handler.
 * @returns {Promise<Response>} 200 (marked when a model is late) or a named 503.
 */
export async function mesoscaleHealthResponse(request, env, now, statusResponse) {
  const response = await readStatus(request, env, now, statusResponse);
  let payload = null;
  try { payload = response ? await response.json() : null; } catch { /* The health response reports invalid status data. */ }
  const failing = statusFailures(response, payload);
  if (failing.length === 0 || !isLateOnly(payload, failing)) return healthJson(failing.length === 0, failing);
  return Response.json(
    { ok: true, stale: true, degraded: failing },
    { headers: { 'Cache-Control': 'public, max-age=5', 'X-Content-Type-Options': 'nosniff' } },
  );
}

/**
 * Reads a job timestamp from its R2 heartbeat object.
 *
 * @param {object} bucket The Mesoscale R2 bucket.
 * @param {string} job The scheduled job name.
 * @returns {Promise<string|null>} The stored ISO timestamp, or null when absent or malformed.
 */
const readHeartbeat = async (bucket, job) => {
  const object = await bucket.get(`${OPS_HEARTBEAT_PREFIX}/${job}.json`);
  if (!object) return null;
  const value = await object.json();
  return isNonEmptyString(value?.at) ? value.at : null;
};

/**
 * Rejects missing, future-dated, and expired heartbeat timestamps.
 *
 * @param {string|null} timestamp The stored heartbeat timestamp.
 * @param {number} now Current time in milliseconds.
 * @returns {boolean} True when the timestamp is present and within the freshness window.
 */
const isFreshHeartbeat = (timestamp, now) => {
  const time = timestamp ? Date.parse(timestamp) : NaN;
  return Number.isFinite(time) && time <= now + 5 * 60_000 && now - time <= OPS_HEARTBEAT_MAX_AGE_MS;
};

/**
 * Aggregates the three independent job heartbeats stored in the existing Mesoscale R2 bucket.
 *
 * @param {object} env The Worker environment holding the Mesoscale bucket binding.
 * @param {number} now Current time in milliseconds.
 * @returns {Promise<Response>} 200 when every job heartbeat is fresh, otherwise a named 503.
 */
export async function opsHealthResponse(env, now) {
  const bucket = env.MESOSCALE_BUCKET;
  if (typeof bucket?.get !== 'function') return healthJson(false, ['ops.storage']);
  const timestamps = await Promise.all(OPS_JOBS.map(async (job) => {
    try { return await readHeartbeat(bucket, job); } catch { return null; }
  }));
  const failing = OPS_JOBS.flatMap((job, index) => isFreshHeartbeat(timestamps[index], now) ? [] : [`ops.${job}.stale`]);
  return healthJson(failing.length === 0, failing);
}

/**
 * Stores one authenticated job timestamp in the existing R2 bucket and returns a bodyless success response.
 *
 * @param {Request} request The incoming heartbeat request.
 * @param {object} env The Worker environment holding the secret and bucket bindings.
 * @param {string} job The scheduled job reporting success.
 * @param {number} now Current time in milliseconds.
 * @returns {Promise<Response>} 204 on success, 403 on bad credentials, 503 when storage fails.
 */
export async function heartbeatResponse(request, env, job, now) {
  const expected = typeof env.OPS_HEARTBEAT_SECRET === 'string' ? env.OPS_HEARTBEAT_SECRET.trim() : '';
  const authorization = request.headers.get('Authorization') || '';
  const provided = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length).trim() : '';
  if (!await timingSafeStringEqual(expected, provided)) return Response.json({ ok: false }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  const bucket = env.MESOSCALE_BUCKET;
  if (typeof bucket?.put !== 'function') return Response.json({ ok: false }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  try {
    await bucket.put(`${OPS_HEARTBEAT_PREFIX}/${job}.json`, JSON.stringify({ at: new Date(now).toISOString() }), {
      httpMetadata: { contentType: 'application/json' },
    });
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
