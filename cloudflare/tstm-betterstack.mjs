/**
 * Better Stack status page and incident API client (fetch-injectable for tests).
 */

const INCIDENTS_ORIGIN = 'https://incidents.betterstack.com';

const authHeaders = (token) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
  Accept: 'application/json',
});

const parseJson = async (response) => {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
};

const resourceRef = (resourceId, status) => ({
  status_page_resource_id: String(resourceId),
  status,
});

/**
 * @param {object} options
 * @param {string} options.token
 * @param {string} options.statusPageId
 * @param {string} options.resourceId
 * @param {string} title
 * @param {string} message
 * @param {'degraded'|'downtime'} resourceStatus
 * @param {typeof globalThis.fetch} fetchImpl
 */
export const createStatusReport = async ({
  token, statusPageId, resourceId, title, message, resourceStatus,
}, fetchImpl = fetch) => {
  const response = await fetchImpl(
    `${INCIDENTS_ORIGIN}/api/v4/status-pages/${statusPageId}/status-reports`,
    {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        title,
        message,
        report_type: 'manual',
        notify_subscribers: false,
        affected_resources: [resourceRef(resourceId, resourceStatus)],
      }),
    },
  );
  const body = await parseJson(response);
  if (!response.ok) throw new Error(`Better Stack status report create failed: HTTP ${response.status}`);
  const id = String(body?.data?.id ?? body?.id ?? '').trim();
  if (!id) throw new Error('Better Stack status report create returned no id');
  return id;
};

/**
 * @param {object} options
 * @param {string} reportId
 * @param {string} message
 * @param {'degraded'|'downtime'|'resolved'} resourceStatus
 */
export const createStatusUpdate = async ({
  token, statusPageId, resourceId, reportId, message, resourceStatus,
}, fetchImpl = fetch) => {
  const response = await fetchImpl(
    `${INCIDENTS_ORIGIN}/api/v4/status-pages/${statusPageId}/status-reports/${reportId}/status-updates`,
    {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        message,
        notify_subscribers: false,
        affected_resources: [resourceRef(resourceId, resourceStatus)],
      }),
    },
  );
  if (response.ok) return;
  const body = await parseJson(response);
  throw new Error(`Better Stack status update failed: HTTP ${response.status} ${JSON.stringify(body?.errors ?? body ?? '')}`);
};

/**
 * @param {object} options
 */
export const createInternalIncident = async ({
  token, requesterEmail, summary, description,
}, fetchImpl = fetch) => {
  const response = await fetchImpl(`${INCIDENTS_ORIGIN}/api/v8/incidents`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      summary,
      description,
      requester_email: requesterEmail,
      email: true,
      call: false,
      sms: false,
      push: false,
      team_wait: null,
      wait: null,
    }),
  });
  const body = await parseJson(response);
  if (!response.ok) throw new Error(`Better Stack internal incident create failed: HTTP ${response.status}`);
  const id = String(body?.data?.id ?? '').trim();
  if (!id) throw new Error('Better Stack internal incident create returned no id');
  return id;
};

/**
 * @param {object} options
 */
export const resolveInternalIncident = async ({
  token, incidentId, resolvedBy = 'API',
}, fetchImpl = fetch) => {
  const response = await fetchImpl(`${INCIDENTS_ORIGIN}/api/v8/incidents/${incidentId}/resolve`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ resolved_by: resolvedBy }),
  });
  if (response.ok) return;
  const body = await parseJson(response);
  const message = JSON.stringify(body?.errors ?? body ?? '').toLowerCase();
  if (response.status === 404) return;
  if (response.status === 409 && message.includes('already resolved')) return;
  throw new Error(`Better Stack incident resolve failed: HTTP ${response.status}`);
};

/**
 * @param {object} options
 * @returns {Promise<Array<{id: string, cause: string|null}>>}
 */
export const listOpenMonitorIncidents = async ({
  token, monitorId,
}, fetchImpl = fetch) => {
  const url = new URL(`${INCIDENTS_ORIGIN}/api/v8/incidents`);
  url.searchParams.set('resolved', 'false');
  url.searchParams.set('monitor_id', monitorId);
  url.searchParams.set('per_page', '50');
  const response = await fetchImpl(url.toString(), { headers: authHeaders(token) });
  const body = await parseJson(response);
  if (!response.ok) throw new Error(`Better Stack incident list failed: HTTP ${response.status}`);
  const rows = Array.isArray(body?.data) ? body.data : [];
  return rows.map((row) => ({
    id: String(row.id),
    cause: row.attributes?.cause ?? null,
    monitorId: row.relationships?.monitor?.data?.id ? String(row.relationships.monitor.data.id) : null,
  })).filter((row) => !monitorId || row.monitorId === String(monitorId));
};

export const LATE_DEGRADED_TITLE = 'Auto-TSTM guidance is running late';
export const LATE_DEGRADED_MESSAGE = 'Cached Auto-TSTM Day 1 or Day 2 guidance is older than expected for its REFS publish cycle. The service remains available; fresh guidance will return after the next successful publish.';
export const LATE_RECOVERY_MESSAGE = 'Auto-TSTM guidance is fresh again for all tracked days.';
export const LATE_SUPERSEDED_BY_OUTAGE_MESSAGE = 'Auto-TSTM availability is degraded; this late-data notice is closed without a recovery announcement.';
export const LATE_SUPERSEDED_LATE_AND_OUTAGE_MESSAGE = 'Auto-TSTM availability is also degraded; this late-data notice is superseded by the outage report.';

export const MONITOR_DOWN_TITLE = 'Auto-TSTM health check failing';
export const MONITOR_DOWN_MESSAGE = 'Monitoring detected that Auto-TSTM stopped responding on beta. The issue is being investigated and updates will follow.';
export const MONITOR_RECOVERY_MESSAGE = 'Auto-TSTM is responding again on beta. A write-up will follow.';

export const INTERNAL_LATE_SUMMARY = 'Auto-TSTM cached guidance is late (internal)';
export const INTERNAL_LATE_DESCRIPTION = 'The scheduled freshness check found Day 1 or Day 2 guidance past its REFS deadline. This is an internal alert; the public status page shows degraded, not a full outage.';