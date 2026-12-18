/**
 * Scheduled Better Stack sync for Auto-TSTM late guidance and monitor outages.
 */

import {
  createInternalIncident,
  createStatusReport,
  createStatusUpdate,
  INTERNAL_LATE_DESCRIPTION,
  INTERNAL_LATE_SUMMARY,
  LATE_DEGRADED_MESSAGE,
  LATE_DEGRADED_TITLE,
  LATE_RECOVERY_MESSAGE,
  LATE_SUPERSEDED_BY_OUTAGE_MESSAGE,
  LATE_SUPERSEDED_LATE_AND_OUTAGE_MESSAGE,
  listOpenMonitorIncidents,
  MONITOR_DOWN_MESSAGE,
  MONITOR_DOWN_TITLE,
  MONITOR_RECOVERY_MESSAGE,
  resolveInternalIncident,
} from './tstm-betterstack.mjs';
import { classifyTstmHealth } from './tstm-health-logic.mjs';

export const TSTM_OPS_STATE_KEY = 'tstm/v1/ops/betterstack-state.json';

const emptyState = () => ({
  lateDegradedReportId: null,
  lateInternalIncidentId: null,
  monitorOutageReportId: null,
  trackedMonitorIncidentId: null,
});

/**
 * @param {object|null|undefined} parsed
 */
const normalizeState = (parsed) => ({
  lateDegradedReportId: parsed?.lateDegradedReportId ? String(parsed.lateDegradedReportId) : null,
  lateInternalIncidentId: parsed?.lateInternalIncidentId ? String(parsed.lateInternalIncidentId) : null,
  monitorOutageReportId: parsed?.monitorOutageReportId ? String(parsed.monitorOutageReportId) : null,
  trackedMonitorIncidentId: parsed?.trackedMonitorIncidentId ? String(parsed.trackedMonitorIncidentId) : null,
});

/**
 * @param {object} bucket
 * @returns {Promise<{ ok: true, state: object } | { ok: false }>}
 */
export const tryLoadOpsState = async (bucket) => {
  if (!bucket?.get) return { ok: true, state: emptyState() };
  try {
    const object = await bucket.get(TSTM_OPS_STATE_KEY);
    if (!object) return { ok: true, state: emptyState() };
    const parsed = JSON.parse(await object.text());
    return { ok: true, state: normalizeState(parsed) };
  } catch (error) {
    console.error('[tstm-status] failed to read ops state', error);
    return { ok: false };
  }
};

/**
 * @param {object} bucket
 * @returns {Promise<object>}
 */
export const loadOpsState = async (bucket) => {
  const loaded = await tryLoadOpsState(bucket);
  if (!loaded.ok) throw new Error('[tstm-status] ops state read failed');
  return loaded.state;
};

/**
 * @param {object} bucket
 * @param {object} state
 */
export const saveOpsState = async (bucket, state) => {
  if (!bucket?.put) return;
  await bucket.put(TSTM_OPS_STATE_KEY, JSON.stringify(state), { httpMetadata: { contentType: 'application/json' } });
};

/**
 * @param {object} env
 * @returns {object|null}
 */
/**
 * @param {unknown} error
 */
const isTerminalBetterStackStateError = (error) => {
  const message = String(error instanceof Error ? error.message : error).toLowerCase();
  return message.includes('http 404')
    || message.includes('http 409')
    || message.includes('http 422')
    || message.includes('already resolved');
};

export const readBetterStackConfig = (env) => {
  const token = env?.BETTERSTACK_API_TOKEN;
  if (!token) return null;
  const statusPageId = env?.BETTERSTACK_STATUS_PAGE_ID;
  const resourceId = env?.BETTERSTACK_TSTM_RESOURCE_ID;
  const monitorId = env?.BETTERSTACK_TSTM_MONITOR_ID;
  const requesterEmail = env?.BETTERSTACK_REQUESTER_EMAIL;
  if (!statusPageId || !resourceId || !monitorId || !requesterEmail) return null;
  return { token, statusPageId, resourceId, monitorId, requesterEmail };
};

/**
 * @param {object} options
 * @param {object} options.env
 * @param {number} options.now
 * @param {Array<[number, object]>} options.entries
 * @param {typeof globalThis.fetch} [options.fetchImpl]
 */
export const runTstmStatusSync = async ({ env, now, entries, fetchImpl = fetch }) => {
  const config = readBetterStackConfig(env);
  if (!config) {
    if (!env?.BETTERSTACK_API_TOKEN) console.error('[tstm-status] BETTERSTACK_API_TOKEN missing; skipping sync');
    else console.error('[tstm-status] Better Stack IDs or requester email missing; skipping sync');
    return;
  }

  const bucket = env.TSTM_BUCKET;
  if (!bucket?.get) {
    console.error('[tstm-status] TSTM_BUCKET missing; skipping sync');
    return;
  }

  const loaded = await tryLoadOpsState(bucket);
  if (!loaded.ok) {
    console.error('[tstm-status] ops state unreadable; skipping sync without mutating Better Stack');
    return;
  }

  const classification = classifyTstmHealth(entries, now);
  /** @type {ReturnType<typeof emptyState>} */
  let state = loaded.state;
  const api = { ...config, fetchImpl };
  const persist = async () => { await saveOpsState(bucket, state); };

  const isLate = classification.lateFailures.length > 0;
  const hasOutage = classification.outageFailures.length > 0;
  const isFresh = classification.healthy;
  const lateOnly = isLate && !hasOutage;

  if (lateOnly && !state.lateDegradedReportId) {
    state.lateDegradedReportId = await createStatusReport({
      token: api.token,
      statusPageId: api.statusPageId,
      resourceId: api.resourceId,
      title: LATE_DEGRADED_TITLE,
      message: LATE_DEGRADED_MESSAGE,
      resourceStatus: 'degraded',
    }, fetchImpl);
    await persist();
  }

  if (isLate && !state.lateInternalIncidentId) {
    state.lateInternalIncidentId = await createInternalIncident({
      token: api.token,
      requesterEmail: api.requesterEmail,
      summary: INTERNAL_LATE_SUMMARY,
      description: `${INTERNAL_LATE_DESCRIPTION} Failures: ${classification.lateFailures.join(', ')}.`,
    }, fetchImpl);
    await persist();
  }

  if (state.lateDegradedReportId && !lateOnly) {
    const closeMessage = isFresh
      ? LATE_RECOVERY_MESSAGE
      : (hasOutage && isLate
        ? LATE_SUPERSEDED_LATE_AND_OUTAGE_MESSAGE
        : LATE_SUPERSEDED_BY_OUTAGE_MESSAGE);
    try {
      await createStatusUpdate({
        token: api.token,
        statusPageId: api.statusPageId,
        resourceId: api.resourceId,
        reportId: state.lateDegradedReportId,
        message: closeMessage,
        resourceStatus: 'resolved',
      }, fetchImpl);
    } catch (error) {
      if (!isTerminalBetterStackStateError(error)) throw error;
      console.error('[tstm-status] late degraded report already closed in Better Stack; clearing tracked id', error);
    }
    state.lateDegradedReportId = null;
    await persist();
  }
  if (isFresh && state.lateInternalIncidentId) {
    try {
      await resolveInternalIncident({
        token: api.token,
        incidentId: state.lateInternalIncidentId,
        resolvedBy: api.requesterEmail,
      }, fetchImpl);
    } catch (error) {
      if (!isTerminalBetterStackStateError(error)) throw error;
      console.error('[tstm-status] late internal incident already closed in Better Stack; clearing tracked id', error);
    }
    state.lateInternalIncidentId = null;
    await persist();
  }

  const openMonitorIncidents = await listOpenMonitorIncidents({
    token: api.token,
    monitorId: api.monitorId,
  }, fetchImpl);
  const activeMonitor = openMonitorIncidents[0] ?? null;

  if (activeMonitor && !state.monitorOutageReportId) {
    state.monitorOutageReportId = await createStatusReport({
      token: api.token,
      statusPageId: api.statusPageId,
      resourceId: api.resourceId,
      title: MONITOR_DOWN_TITLE,
      message: MONITOR_DOWN_MESSAGE,
      resourceStatus: 'downtime',
    }, fetchImpl);
    state.trackedMonitorIncidentId = activeMonitor.id;
    await persist();
  }

  if (!activeMonitor && state.monitorOutageReportId) {
    try {
      await createStatusUpdate({
        token: api.token,
        statusPageId: api.statusPageId,
        resourceId: api.resourceId,
        reportId: state.monitorOutageReportId,
        message: MONITOR_RECOVERY_MESSAGE,
        resourceStatus: 'resolved',
      }, fetchImpl);
    } catch (error) {
      if (!isTerminalBetterStackStateError(error)) throw error;
      console.error('[tstm-status] monitor outage report already closed in Better Stack; clearing tracked id', error);
    }
    state.monitorOutageReportId = null;
    state.trackedMonitorIncidentId = null;
    await persist();
  } else if (activeMonitor && state.trackedMonitorIncidentId && activeMonitor.id !== state.trackedMonitorIncidentId) {
    state.trackedMonitorIncidentId = activeMonitor.id;
    await persist();
  }

  if (hasOutage && isLate) {
    console.error('[tstm-status] availability outage with late guidance', {
      outage: classification.outageFailures,
      late: classification.lateFailures,
    });
  }
};