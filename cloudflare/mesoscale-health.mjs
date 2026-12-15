import { healthJson } from './health-checks.mjs';

const HEALTH_TTL = 60;
const OPS_HEARTBEAT_MAX_AGE_MS = 90 * 60 * 1000;
const OPS_HEARTBEAT_PREFIX = 'mesoscale/v1/ops/heartbeats';
const OPS_JOBS = ['scheduler', 'mesoscale-ingest', 'tstm-ingest'];

/** Checks that a credential or stored timestamp is a non-empty string. */
const isNonEmptyString = (value) => typeof value === 'string' && value.length > 0;

/** Compares heartbeat credentials without returning secret material or timing-sensitive string equality. */
const timingSafeStringEqual = async (left, right) => {
  if (!isNonEmptyString(left) || !isNonEmptyString(right)) return false;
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

/** Runs the existing status handler while sanitizing unexpected storage errors. */
const readStatus = async (request, env, now, statusResponse) => {
  try {
    return await statusResponse(request, env, now);
  } catch {
    return null;
  }
};

/** Extracts model-level failures from a parsed public status response. */
const statusFailures = (response, payload) => {
  if (!response || response.status !== 200 || !Array.isArray(payload?.models)) return ['mesoscale.status_unavailable'];
  return payload.models.flatMap((model) => [
    ...(model.health === 'complete' ? [] : [`mesoscale.${model.modelId}.quality`]),
    ...(model.stale || model.ageMinutes === null ? [`mesoscale.${model.modelId}.stale`] : []),
  ]);
};

/** Reuses the public status response and converts each incomplete or stale model into a named 503 failure. */
export async function mesoscaleHealthResponse(request, env, now, statusResponse) {
  const response = await readStatus(request, env, now, statusResponse);
  let payload = null;
  try { payload = response ? await response.json() : null; } catch { /* The health response reports invalid status data. */ }
  const failing = statusFailures(response, payload);
  return healthJson(failing.length === 0, failing, HEALTH_TTL);
}

/** Reads a job timestamp from its R2 heartbeat object. */
const readHeartbeat = async (bucket, job) => {
  const object = await bucket.get(`${OPS_HEARTBEAT_PREFIX}/${job}.json`);
  if (!object) return null;
  const value = await object.json();
  return isNonEmptyString(value?.at) ? value.at : null;
};

/** Rejects missing, future-dated, and expired heartbeat timestamps. */
const isFreshHeartbeat = (timestamp, now) => {
  const time = timestamp ? Date.parse(timestamp) : NaN;
  return Number.isFinite(time) && time <= now + 5 * 60_000 && now - time <= OPS_HEARTBEAT_MAX_AGE_MS;
};

/** Aggregates the three independent job heartbeats stored in the existing Mesoscale R2 bucket. */
export async function opsHealthResponse(env, now) {
  const bucket = env.MESOSCALE_BUCKET;
  if (typeof bucket?.get !== 'function') return healthJson(false, ['ops.storage'], HEALTH_TTL);
  const timestamps = await Promise.all(OPS_JOBS.map(async (job) => {
    try { return await readHeartbeat(bucket, job); } catch { return null; }
  }));
  const failing = OPS_JOBS.flatMap((job, index) => isFreshHeartbeat(timestamps[index], now) ? [] : [`ops.${job}.stale`]);
  return healthJson(failing.length === 0, failing, HEALTH_TTL);
}

/** Stores one authenticated job timestamp in the existing R2 bucket and returns a bodyless success response. */
export async function heartbeatResponse(request, env, job, now) {
  const expected = typeof env.OPS_HEARTBEAT_SECRET === 'string' ? env.OPS_HEARTBEAT_SECRET : '';
  const authorization = request.headers.get('Authorization') || '';
  const provided = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : '';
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
