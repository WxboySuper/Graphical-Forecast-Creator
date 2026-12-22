/**
 * Per-workspace cloud-cycle quotas, shared by the Firebase server and the D1 Worker.
 *
 * A cycle with no metadata workspaceId is a legacy Severe record and counts
 * against the Severe cap. The D1 triggers in cloudflare/migrations/0006 hard-code
 * the same caps in SQL; keep them in step with this table.
 */
'use strict';

const LEGACY_CLOUD_CYCLE_WORKSPACE = 'severe';

// Winter's cap is provisional. Caps are per workspace, so one workspace cannot use up another's room.
const CLOUD_CYCLE_QUOTA_BY_WORKSPACE = Object.freeze({
  severe: 100,
  mesoscale: 100,
  custom: 100,
  tropical: 100,
  winter: 100,
});

const MAX_CLOUD_CYCLES_TOTAL = Object.values(CLOUD_CYCLE_QUOTA_BY_WORKSPACE).reduce((sum, cap) => sum + cap, 0);

/** Returns the workspace a cycle counts against, treating a missing workspaceId as legacy Severe. */
const getCloudCycleWorkspace = (metadata) => metadata?.workspaceId ?? LEGACY_CLOUD_CYCLE_WORKSPACE;

/** Returns the cycle cap for a workspace id, or 0 for an unknown id. */
const getCloudCycleQuota = (workspaceId) => (typeof workspaceId === 'string' && Object.hasOwn(CLOUD_CYCLE_QUOTA_BY_WORKSPACE, workspaceId) ? CLOUD_CYCLE_QUOTA_BY_WORKSPACE[workspaceId] : 0);

module.exports = {
  CLOUD_CYCLE_QUOTA_BY_WORKSPACE,
  LEGACY_CLOUD_CYCLE_WORKSPACE,
  MAX_CLOUD_CYCLES_TOTAL,
  getCloudCycleQuota,
  getCloudCycleWorkspace,
};
