/**
 * Scheduled Better Stack sync for Auto-TSTM late guidance and monitor outages.
 */

import {
  createInternalIncident,
  createStatusReport,
  createStatusUpdate,
  INTERNAL_LATE_DESCRIPTION,
  INTERNAL_LATE_SUMMARY,
  isTerminalBetterStackStateError,
  LATE_DEGRADED_MESSAGE,
  LATE_DEGRADED_TITLE,
  LATE_RECOVERY_MESSAGE,
  LATE_ROLLBACK_MESSAGE,
  LATE_SUPERSEDED_BY_MONITOR_MESSAGE,
  LATE_SUPERSEDED_BY_OUTAGE_MESSAGE,
  LATE_SUPERSEDED_LATE_AND_OUTAGE_MESSAGE,
  listOpenInternalIncidentIds,
  listOpenMonitorIncidents,
  listOpenStatusReportIds,
  MONITOR_DOWN_MESSAGE,
  MONITOR_DOWN_TITLE,
  MONITOR_OUTAGE_ROLLBACK_MESSAGE,
  MONITOR_RECOVERY_MESSAGE,
  resolveInternalIncident,
} from './tstm-betterstack.mjs';
import { classifyTstmHealth } from './tstm-health-logic.mjs';
import { scrubLogText } from './log-scrub.mjs';

/** Scrubs an error message before logging it. */
const errorLogText = (error) => scrubLogText(error instanceof Error ? error.message : String(error));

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
 * @param {Array<[number, object]>} entries
 */
export const hasStorageReadFailure = (entries) => entries.some(([, entry]) => entry?.storageReadError === true);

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
    console.error('[tstm-status] failed to read ops state', errorLogText(error));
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
 * @param {object} bucket
 * @param {object} state
 */
export const persistOpsStateWithRetry = async (bucket, state) => {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await saveOpsState(bucket, state);
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
};

/**
 * @param {() => Promise<void>} persist
 * @param {() => Promise<void>} rollback
 */
const persistStateOrRollback = async (persist, rollback) => {
  try {
    await persist();
  } catch (error) {
    try {
      await rollback();
    } catch (rollbackError) {
      console.error('[tstm-status] rollback after persist failure failed', errorLogText(rollbackError));
    }
    throw error;
  }
};

/**
 * @param {(object) => Promise<void>} persist
 * @param {() => void} applyLocal
 * @param {() => void} clearLocal
 * @param {() => Promise<void>} rollbackRemote
 */
const trackRemoteStateAfterCreate = async (persist, applyLocal, clearLocal, rollbackRemote) => {
  applyLocal();
  await persistStateOrRollback(persist, async () => {
    clearLocal();
    await rollbackRemote();
  });
};

/**
 * @param {object} env
 * @returns {object|null}
 */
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
 * @param {object} api
 * @param {object} state
 * @param {(object) => Promise<void>} persist
 * @param {string} reportId
 * @param {string} message
 */
const resolveTrackedLateDegradedReport = async (api, state, persist, reportId, message) => {
  try {
    await createStatusUpdate({
      token: api.token,
      statusPageId: api.statusPageId,
      resourceId: api.resourceId,
      reportId,
      message,
      resourceStatus: 'resolved',
    }, api.fetchImpl);
  } catch (error) {
    if (!isTerminalBetterStackStateError(error)) throw error;
    console.error('[tstm-status] late degraded report already closed in Better Stack; clearing tracked id', errorLogText(error));
  }
  state.lateDegradedReportId = null;
  await persist();
};

/**
 * Runs one Better Stack sync step, recording failures so later steps still run.
 *
 * @param {Array<unknown>} errors
 * @param {string} label
 * @param {() => Promise<void>} step
 */
const runSyncStep = async (errors, label, step) => {
  try {
    await step();
  } catch (error) {
    errors.push(error);
    console.error(`[tstm-status] ${label} failed`, errorLogText(error));
  }
};

/**
 * @param {Array<unknown>} errors
 * @param {string} message
 */
const throwSyncErrors = (errors, message) => {
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, message);
};

/**
 * Reuses the open report with this title, or creates one. A report whose create id was lost, or
 * whose state write never happened, is found here on a later tick instead of being duplicated.
 * The lookup is bounded to the newest pages (STATUS_REPORT_SCAN_MAX_PAGES), so an open report older
 * than that window is not found and a new one can be created. A failed lookup throws, so nothing is
 * created while the open-report state is unknown.
 *
 * @param {object} api
 * @param {{title: string, message: string, resourceStatus: 'degraded'|'downtime'}} report
 * @returns {Promise<{id: string, created: boolean}>} `created` is false for an adopted item
 */
const reuseOrCreateStatusReport = async (api, { title, message, resourceStatus }) => {
  const openIds = await listOpenStatusReportIds({ token: api.token, statusPageId: api.statusPageId, resourceId: api.resourceId, title }, api.fetchImpl);
  if (openIds.length > 0) {
    if (openIds.length > 1) console.error(`[tstm-status] ${openIds.length} open reports share one title; reusing the first`);
    return { id: openIds[0], created: false };
  }
  const id = await createStatusReport({
    token: api.token,
    statusPageId: api.statusPageId,
    resourceId: api.resourceId,
    title,
    message,
    resourceStatus,
  }, api.fetchImpl);
  return { id, created: true };
};

/**
 * Reuses the open internal incident with this summary, or creates one. Same guarantees as
 * reuseOrCreateStatusReport.
 *
 * @param {object} api
 * @param {{summary: string, description: string}} incident
 * @returns {Promise<{id: string, created: boolean}>} `created` is false for an adopted item
 */
const reuseOrCreateInternalIncident = async (api, { summary, description }) => {
  const openIds = await listOpenInternalIncidentIds({ token: api.token, summary }, api.fetchImpl);
  if (openIds.length > 0) {
    if (openIds.length > 1) console.error(`[tstm-status] ${openIds.length} open internal incidents share one summary; reusing the first`);
    return { id: openIds[0], created: false };
  }
  const id = await createInternalIncident({
    token: api.token,
    requesterEmail: api.requesterEmail,
    summary,
    description,
  }, api.fetchImpl);
  return { id, created: true };
};

/**
 * Internal incidents are shared by every deployment on the team, so the summary names this
 * deployment's monitor. Another deployment's incident then never matches, so it is never adopted
 * or resolved here.
 *
 * @param {{monitorId: string}} api
 */
const scopedInternalLateSummary = (api) => `${INTERNAL_LATE_SUMMARY} (monitor ${api.monitorId})`;

/**
 * @param {boolean} isFresh
 * @param {boolean} hasOutage
 * @param {boolean} isLate
 */
const lateDegradedCloseMessage = (isFresh, hasOutage, isLate) => {
  if (isFresh) return LATE_RECOVERY_MESSAGE;
  if (hasOutage && isLate) return LATE_SUPERSEDED_LATE_AND_OUTAGE_MESSAGE;
  return LATE_SUPERSEDED_BY_OUTAGE_MESSAGE;
};

/**
 * Closes late degraded reports that a failed state write and rollback left open with no tracked id.
 * Only what a successful lookup returns is closed, so a failed lookup closes nothing. Terminal close
 * errors mean Better Stack already closed the report, so they are logged and skipped.
 *
 * @param {object} options
 * @param {object} options.api
 * @param {string} options.closeMessage the same notice the tracked close would post
 * @param {Array<unknown>} options.errors collects per-step failures for the caller
 */
const closeOrphanedLateReports = async ({ api, closeMessage, errors }) => {
  await runSyncStep(errors, 'orphaned late degraded report close', async () => {
    const orphanIds = await listOpenStatusReportIds({
      token: api.token,
      statusPageId: api.statusPageId,
      resourceId: api.resourceId,
      title: LATE_DEGRADED_TITLE,
    }, api.fetchImpl);
    for (const reportId of orphanIds) {
      try {
        await createStatusUpdate({
          token: api.token,
          statusPageId: api.statusPageId,
          resourceId: api.resourceId,
          reportId,
          message: closeMessage,
          resourceStatus: 'resolved',
        }, api.fetchImpl);
      } catch (error) {
        if (!isTerminalBetterStackStateError(error)) throw error;
        console.error('[tstm-status] orphaned late degraded report already closed in Better Stack; skipping', errorLogText(error));
      }
    }
  });
};

/**
 * A healthy tick with no tracked id may still find an internal incident orphaned by a failed state
 * write and rollback. Only what a successful lookup returns is resolved.
 *
 * @param {object} options
 * @param {object} options.api
 * @param {{lateInternalIncidentId: string|null}} options.state
 * @param {Array<unknown>} options.errors collects per-step failures for the caller
 */
const closeOrphanedLateIncidents = async ({ api, state, errors }) => {
  if (state.lateInternalIncidentId) return;
  await runSyncStep(errors, 'orphaned internal incident resolve', async () => {
    const orphanIds = await listOpenInternalIncidentIds({
      token: api.token,
      summary: scopedInternalLateSummary(api),
    }, api.fetchImpl);
    for (const incidentId of orphanIds) {
      await resolveInternalIncident({
        token: api.token,
        incidentId,
        resolvedBy: api.requesterEmail,
      }, api.fetchImpl);
    }
  });
};

export const runLateDataSync = async ({
  api, state, persist, now, entries, activeMonitor, monitorIncidentsUnavailable,
}) => {
  if (hasStorageReadFailure(entries)) {
    console.error('[tstm-status] storage read failure; skipping late-data Better Stack decisions this run');
    return;
  }
  if (monitorIncidentsUnavailable) {
    console.error('[tstm-status] monitor incident list unavailable; skipping late-data Better Stack decisions this run');
    return;
  }

  const classification = classifyTstmHealth(entries, now);
  const isLate = classification.lateFailures.length > 0;
  const hasOutage = classification.outageFailures.length > 0;
  const isFresh = classification.healthy;
  const lateOnly = isLate && !hasOutage;
  const monitorOutageLive = Boolean(activeMonitor) || Boolean(state.monitorOutageReportId);
  // Same condition under which the tracked late report is closed below.
  const closesTrackedLate = !lateOnly && !monitorOutageLive;
  const errors = [];

  if (lateOnly && !state.lateDegradedReportId && !monitorOutageLive) {
    await runSyncStep(errors, 'late degraded report create', async () => {
      const { id: reportId, created } = await reuseOrCreateStatusReport(api, {
        title: LATE_DEGRADED_TITLE,
        message: LATE_DEGRADED_MESSAGE,
        resourceStatus: 'degraded',
      });
      await trackRemoteStateAfterCreate(
        persist,
        () => { state.lateDegradedReportId = reportId; },
        () => { state.lateDegradedReportId = null; },
        async () => {
          if (!created) return;
          try {
            await createStatusUpdate({
              token: api.token,
              statusPageId: api.statusPageId,
              resourceId: api.resourceId,
              reportId,
              message: LATE_ROLLBACK_MESSAGE,
              resourceStatus: 'resolved',
            }, api.fetchImpl);
          } catch (rollbackError) {
            if (!isTerminalBetterStackStateError(rollbackError)) throw rollbackError;
          }
        },
      );
    });
  }

  if (isLate && !state.lateInternalIncidentId) {
    await runSyncStep(errors, 'late internal incident create', async () => {
      const { id: incidentId, created } = await reuseOrCreateInternalIncident(api, {
        summary: scopedInternalLateSummary(api),
        description: `${INTERNAL_LATE_DESCRIPTION} Failures: ${classification.lateFailures.join(', ')}.`,
      });
      await trackRemoteStateAfterCreate(
        persist,
        () => { state.lateInternalIncidentId = incidentId; },
        () => { state.lateInternalIncidentId = null; },
        async () => {
          if (!created) return;
          await resolveInternalIncident({
            token: api.token,
            incidentId,
            resolvedBy: api.requesterEmail,
          }, api.fetchImpl);
        },
      );
    });
  }

  if (state.lateDegradedReportId && !lateOnly && !monitorOutageLive) {
    await runSyncStep(errors, 'late degraded report close', async () => {
      await resolveTrackedLateDegradedReport(
        api, state, persist, state.lateDegradedReportId,
        lateDegradedCloseMessage(isFresh, hasOutage, isLate),
      );
    });
  }

  if (isFresh && state.lateInternalIncidentId) {
    await runSyncStep(errors, 'late internal incident resolve', async () => {
      await resolveInternalIncident({
        token: api.token,
        incidentId: state.lateInternalIncidentId,
        resolvedBy: api.requesterEmail,
      }, api.fetchImpl);
      state.lateInternalIncidentId = null;
      await persist();
    });
  }

  // A tracked-id-less late report is closed on every tick where the tracked path would close one,
  // including outage-only ticks. A live monitor outage gets its own notice, and only on healthy ticks.
  if (!state.lateDegradedReportId && (isFresh || closesTrackedLate)) {
    await closeOrphanedLateReports({
      api,
      closeMessage: monitorOutageLive
        ? LATE_SUPERSEDED_BY_MONITOR_MESSAGE
        : lateDegradedCloseMessage(isFresh, hasOutage, isLate),
      errors,
    });
  }
  if (isFresh) {
    await closeOrphanedLateIncidents({ api, state, errors });
  }

  if (hasOutage && isLate) {
    console.error('[tstm-status] availability outage with late guidance', {
      outage: classification.outageFailures,
      late: classification.lateFailures,
    });
  }

  throwSyncErrors(errors, '[tstm-status] late-data sync partial failure');
};

/** Closes open monitor-outage reports that no saved id points to, after the monitor has recovered. */
const closeOrphanedMonitorOutageReports = async (api) => {
  const orphanIds = await listOpenStatusReportIds({
    token: api.token,
    statusPageId: api.statusPageId,
    resourceId: api.resourceId,
    title: MONITOR_DOWN_TITLE,
  }, api.fetchImpl);
  for (const reportId of orphanIds) {
    try {
      await createStatusUpdate({
        token: api.token,
        statusPageId: api.statusPageId,
        resourceId: api.resourceId,
        reportId,
        message: MONITOR_RECOVERY_MESSAGE,
        resourceStatus: 'resolved',
      }, api.fetchImpl);
    } catch (error) {
      if (!isTerminalBetterStackStateError(error)) throw error;
      console.error('[tstm-status] orphaned monitor outage report already closed in Better Stack; skipping', errorLogText(error));
    }
  }
};
/**
 * @param {object} options
 * @param {Array<{id: string}>|null} openMonitorIncidents null when the incident list could not be loaded
 */
export const runMonitorOutageSync = async ({
  api, state, persist, openMonitorIncidents,
}) => {
  if (openMonitorIncidents === null) {
    console.error('[tstm-status] monitor incident list unavailable; skipping monitor-outage reconciliation');
    return;
  }

  const activeMonitor = openMonitorIncidents[0] ?? null;
  const errors = [];

  if (activeMonitor && state.lateDegradedReportId) {
    await runSyncStep(errors, 'late degraded report close for monitor outage', async () => {
      await resolveTrackedLateDegradedReport(
        api, state, persist, state.lateDegradedReportId, LATE_SUPERSEDED_BY_MONITOR_MESSAGE,
      );
    });
  }

  if (activeMonitor && !state.monitorOutageReportId) {
    await runSyncStep(errors, 'monitor downtime report create', async () => {
      const { id: reportId, created } = await reuseOrCreateStatusReport(api, {
        title: MONITOR_DOWN_TITLE,
        message: MONITOR_DOWN_MESSAGE,
        resourceStatus: 'downtime',
      });
      const trackedIncidentId = activeMonitor.id;
      await trackRemoteStateAfterCreate(
        persist,
        () => {
          state.monitorOutageReportId = reportId;
          state.trackedMonitorIncidentId = trackedIncidentId;
        },
        () => {
          state.monitorOutageReportId = null;
          state.trackedMonitorIncidentId = null;
        },
        async () => {
          if (!created) return;
          try {
            await createStatusUpdate({
              token: api.token,
              statusPageId: api.statusPageId,
              resourceId: api.resourceId,
              reportId,
              message: MONITOR_OUTAGE_ROLLBACK_MESSAGE,
              resourceStatus: 'resolved',
            }, api.fetchImpl);
          } catch (resolveError) {
            if (!isTerminalBetterStackStateError(resolveError)) throw resolveError;
          }
        },
      );
    });
  }

  if (!activeMonitor && state.monitorOutageReportId) {
    await runSyncStep(errors, 'monitor outage report close', async () => {
      try {
        await createStatusUpdate({
          token: api.token,
          statusPageId: api.statusPageId,
          resourceId: api.resourceId,
          reportId: state.monitorOutageReportId,
          message: MONITOR_RECOVERY_MESSAGE,
          resourceStatus: 'resolved',
        }, api.fetchImpl);
      } catch (error) {
        if (!isTerminalBetterStackStateError(error)) throw error;
        console.error('[tstm-status] monitor outage report already closed in Better Stack; clearing tracked id', errorLogText(error));
      }
      state.monitorOutageReportId = null;
      state.trackedMonitorIncidentId = null;
      await persist();
    });
  } else if (!activeMonitor && !state.monitorOutageReportId) {
    await runSyncStep(errors, 'orphaned monitor outage report close', () => closeOrphanedMonitorOutageReports(api));
  } else if (activeMonitor && state.trackedMonitorIncidentId && activeMonitor.id !== state.trackedMonitorIncidentId) {
    state.trackedMonitorIncidentId = activeMonitor.id;
    await persist();
  }

  throwSyncErrors(errors, '[tstm-status] monitor-outage sync partial failure');
};

/** @param {object} state */
export const hasTrackedBetterStackOpsState = (state) => Boolean(
  state?.lateDegradedReportId
  || state?.lateInternalIncidentId
  || state?.monitorOutageReportId
  || state?.trackedMonitorIncidentId,
);

/**
 * Closes tracked Better Stack reports/incidents when Auto-TSTM is disabled on the deployment.
 * Does not open new degraded/downtime state or read TSTM guidance payloads.
 *
 * @param {object} options
 * @param {object} options.env
 * @param {typeof globalThis.fetch} [options.fetchImpl]
 */
export const runTrackedOpsStateTeardown = async ({ env, fetchImpl = fetch }) => {
  const config = readBetterStackConfig(env);
  if (!config) return;

  const bucket = env.TSTM_BUCKET;
  if (!bucket?.get || !bucket?.put) return;

  const loaded = await tryLoadOpsState(bucket);
  if (!loaded.ok || !hasTrackedBetterStackOpsState(loaded.state)) return;

  /** @type {ReturnType<typeof emptyState>} */
  let state = loaded.state;
  const api = { ...config, fetchImpl };
  const persist = async () => { await persistOpsStateWithRetry(bucket, state); };
  const errors = [];

  if (state.lateDegradedReportId) {
    await runSyncStep(errors, 'capability-disabled late degraded close', async () => {
      await resolveTrackedLateDegradedReport(
        api, state, persist, state.lateDegradedReportId, LATE_RECOVERY_MESSAGE,
      );
    });
  }

  if (state.lateInternalIncidentId) {
    await runSyncStep(errors, 'capability-disabled internal incident resolve', async () => {
      await resolveInternalIncident({
        token: api.token,
        incidentId: state.lateInternalIncidentId,
        resolvedBy: api.requesterEmail,
      }, api.fetchImpl);
      state.lateInternalIncidentId = null;
      await persist();
    });
  }

  if (state.monitorOutageReportId) {
    await runSyncStep(errors, 'capability-disabled monitor outage close', async () => {
      try {
        await createStatusUpdate({
          token: api.token,
          statusPageId: api.statusPageId,
          resourceId: api.resourceId,
          reportId: state.monitorOutageReportId,
          message: MONITOR_RECOVERY_MESSAGE,
          resourceStatus: 'resolved',
        }, api.fetchImpl);
      } catch (error) {
        if (!isTerminalBetterStackStateError(error)) throw error;
        console.error('[tstm-status] monitor outage report already closed in Better Stack; clearing tracked id', errorLogText(error));
      }
      state.monitorOutageReportId = null;
      state.trackedMonitorIncidentId = null;
      await persist();
    });
  } else if (state.trackedMonitorIncidentId) {
    state.trackedMonitorIncidentId = null;
    await persist();
  }

  throwSyncErrors(errors, '[tstm-status] capability teardown partial failure');
};

/**
 * @param {object} options
 * @param {object} options.env
 * @param {number} options.now
 * @param {Array<[number, object]>} options.entries
 * @param {typeof globalThis.fetch} [options.fetchImpl]
 * @returns {Promise<boolean>} true when the sync ran, false when it skipped before changing Better Stack
 */
export const runTstmStatusSync = async ({ env, now, entries, fetchImpl = fetch }) => {
  const config = readBetterStackConfig(env);
  if (!config) {
    if (!env?.BETTERSTACK_API_TOKEN) console.error('[tstm-status] BETTERSTACK_API_TOKEN missing; skipping sync');
    else console.error('[tstm-status] Better Stack IDs or requester email missing; skipping sync');
    return false;
  }

  const bucket = env.TSTM_BUCKET;
  if (!bucket?.get || !bucket?.put) {
    console.error('[tstm-status] TSTM_BUCKET must support get and put; skipping sync');
    return false;
  }

  if (!entries.length) {
    console.error('[tstm-status] no health entries observed; skipping sync');
    return false;
  }

  const loaded = await tryLoadOpsState(bucket);
  if (!loaded.ok) {
    console.error('[tstm-status] ops state unreadable; skipping sync without mutating Better Stack');
    return false;
  }

  /** @type {ReturnType<typeof emptyState>} */
  let state = loaded.state;
  const api = { ...config, fetchImpl };
  const persist = async () => { await persistOpsStateWithRetry(bucket, state); };
  const syncErrors = [];

  let openMonitorIncidents = null;
  try {
    openMonitorIncidents = await listOpenMonitorIncidents({
      token: api.token,
      monitorId: api.monitorId,
      ignoreIncidentIds: state.lateInternalIncidentId ? [state.lateInternalIncidentId] : [],
    }, fetchImpl);
  } catch (error) {
    console.error('[tstm-status] failed to list open monitor incidents', errorLogText(error));
    syncErrors.push(error);
    openMonitorIncidents = null;
  }

  const activeMonitor = openMonitorIncidents?.[0] ?? null;

  try {
    await runMonitorOutageSync({
      api, state, persist, openMonitorIncidents,
    });
  } catch (error) {
    syncErrors.push(error);
    console.error('[tstm-status] monitor-outage sync failed', errorLogText(error));
  }

  try {
    await runLateDataSync({
      api,
      state,
      persist,
      now,
      entries,
      activeMonitor,
      monitorIncidentsUnavailable: openMonitorIncidents === null,
    });
  } catch (error) {
    syncErrors.push(error);
    console.error('[tstm-status] late-data sync failed', errorLogText(error));
  }

  if (syncErrors.length === 1) throw syncErrors[0];
  if (syncErrors.length > 1) {
    throw new AggregateError(syncErrors, '[tstm-status] partial sync failure');
  }
  return true;
};