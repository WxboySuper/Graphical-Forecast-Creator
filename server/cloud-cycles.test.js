'use strict';

/**
 * Cloud-cycles server test boundary: this suite verifies validation, limits,
 * authorization, persistence, and lifecycle behavior for hosted forecast-cycle
 * documents without requiring the production HTTP service.
 */

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const {
  MAX_CLOUD_CYCLES_TOTAL,
  getPayloadBytes,
  readCloudCycleRequest,
  saveCloudCycle,
} = require('./cloud-cycles');
const { CLOUD_CYCLE_QUOTA_BY_WORKSPACE } = require('./cloud-cycle-quota');

const createRef = (path) => ({
  path,
  collection: (name) => ({ doc: (id) => createRef(`${path}/${name}/${id}`) }),
});

/** Builds a fake Firestore whose user query returns one metadata doc per entry in existingWorkspaces (null = legacy, no workspaceId). */
const createDb = ({ existingWorkspaces = [], existingCycle = null } = {}) => {
  const queries = [];
  const writes = new Map();
  const existingDocs = existingWorkspaces.map((workspaceId) => ({
    data: () => (workspaceId ? { workspaceId } : {}),
  }));
  const cloudCycles = {
    doc: (id) => createRef(`cloudCycles/${id}`),
    where: (field, operator, value) => {
      const query = {
        field,
        operator,
        value,
        select: () => query,
        limit: (limit) => {
          query.limit = limit;
          queries.push(query);
          return query;
        },
      };
      return query;
    },
  };

  return {
    queries,
    writes,
    collection: (name) => {
      if (name !== 'cloudCycles') throw new Error(`Unexpected collection: ${name}`);
      return cloudCycles;
    },
    runTransaction: async (callback) => callback({
      get: async (target) => {
        if (target.field === 'userId') return { docs: existingDocs, size: existingDocs.length };
        return { exists: Boolean(existingCycle), data: () => existingCycle };
      },
      set: (ref, value) => writes.set(ref.path, value),
    }),
  };
};

/** Builds a save input for cycle-1 owned by user-1, with optional workspace metadata. */
const newCycle = (metadata = {}) => ({
  id: 'cycle-1',
  label: 'Cycle 1',
  cycleDate: '2026-08-09',
  payloadJson: '{}',
  payloadBytes: 2,
  metadata: { id: 'cycle-1', userId: 'user-1', ...metadata },
});

describe('cloud-cycle server contract', () => {
  const validWorkflowMetadata = {
    id: 'workflow-1', workflowId: 'workflow-1', cycleDate: '2026-08-09', status: 'in-progress',
    outlookVersions: [{ version: 1, status: 'in-progress', createdAt: '2026-08-09T00:00:00Z' }],
    createdAt: '2026-08-09T00:00:00Z', updatedAt: '2026-08-09T00:00:00Z',
  };

  it('derives UTF-8 payload bytes on the server request boundary', () => {
    const payloadJson = '{"label":"café"}';
    const cycle = readCloudCycleRequest({
      id: 'cycle-1',
      userId: 'user-1',
      label: 'Cycle 1',
      cycleDate: '2026-08-09',
      payloadJson,
      metadata: { id: 'cycle-1', userId: 'user-1' },
    }, 'user-1');

    assert.equal(cycle.payloadBytes, getPayloadBytes(payloadJson));
  });

  it('rejects unknown and oversized metadata fields', () => {
    const base = {
      id: 'cycle-1',
      userId: 'user-1',
      label: 'Cycle 1',
      cycleDate: '2026-08-09',
      payloadJson: '{}',
    };

    assert.equal(readCloudCycleRequest({ ...base, metadata: { id: 'cycle-1', unexpected: true } }, 'user-1'), null);
    assert.equal(readCloudCycleRequest({ ...base, metadata: { label: 'x'.repeat(257) } }, 'user-1'), null);
    assert.equal(readCloudCycleRequest({ ...base, metadata: { totalFeatures: -1 } }, 'user-1'), null);
  });

  it('rejects empty cycle ids and dates before Firestore path construction', () => {
    const base = {
      id: 'cycle-1',
      userId: 'user-1',
      label: 'Cycle 1',
      cycleDate: '2026-08-09',
      payloadJson: '{}',
      metadata: { id: 'cycle-1', userId: 'user-1' },
    };

    assert.equal(readCloudCycleRequest({ ...base, id: '' }, 'user-1'), null);
    assert.equal(readCloudCycleRequest({ ...base, cycleDate: '' }, 'user-1'), null);
  });

  it('bounds the new-cycle quota query and writes metadata and payload separately', async () => {
    const db = createDb({ existingWorkspaces: Array(99).fill(null) });
    const payloadJson = '{"forecast":true}';

    await saveCloudCycle(db, 'user-1', {
      id: 'cycle-1',
      label: 'Cycle 1',
      cycleDate: '2026-08-09',
      payloadJson,
      payloadBytes: getPayloadBytes(payloadJson),
      metadata: { id: 'cycle-1', userId: 'user-1' },
    });

    assert.equal(db.queries[0].limit, MAX_CLOUD_CYCLES_TOTAL + 1);
    assert.equal(db.writes.get('cloudCycles/cycle-1').payloadBytes, getPayloadBytes(payloadJson));
    assert.equal(db.writes.get('cloudCycles/cycle-1/payload/payload').payloadJson, payloadJson);
  });

  it('rejects oversized metadata, invalid workflow metadata, and non-boolean flags', () => {
    const base = { id: 'cycle-1', userId: 'user-1', label: 'Cycle 1', cycleDate: '2026-08-09', payloadJson: '{}', metadata: { id: 'cycle-1', userId: 'user-1' } };
    assert.equal(readCloudCycleRequest({ ...base, metadata: { ...base.metadata, label: 'x'.repeat(16 * 1024) } }, 'user-1'), null);
    assert.equal(readCloudCycleRequest({ ...base, metadata: { ...base.metadata, workflowMetadata: { ...validWorkflowMetadata, outlookVersions: [{ version: 1, status: 'invalid', createdAt: 'now' }] } } }, 'user-1'), null);
    assert.equal(readCloudCycleRequest({ ...base, metadata: { ...base.metadata, isReadOnly: 'false' } }, 'user-1'), null);
  });

  it('accepts a complete valid workflow metadata contract', () => {
    const cycle = readCloudCycleRequest({
      id: 'cycle-1', userId: 'user-1', label: 'Cycle 1', cycleDate: '2026-08-09', payloadJson: '{}',
      metadata: { id: 'cycle-1', userId: 'user-1', isReadOnly: false, workflowMetadata: validWorkflowMetadata },
    }, 'user-1');
    assert.deepEqual(cycle.metadata.workflowMetadata, validWorkflowMetadata);
  });

  it('counts legacy cycles without a workspaceId against the Severe cap', async () => {
    const db = createDb({ existingWorkspaces: Array(CLOUD_CYCLE_QUOTA_BY_WORKSPACE.severe).fill(null) });

    await assert.rejects(
      () => saveCloudCycle(db, 'user-1', newCycle({ workspaceId: 'severe' })),
      (error) => error.code === 'CLOUD_QUOTA_EXCEEDED',
    );
    assert.equal(db.writes.size, 0);
  });

  it('counts Winter cycles against their own cap, not Severe', async () => {
    const db = createDb({ existingWorkspaces: Array(CLOUD_CYCLE_QUOTA_BY_WORKSPACE.severe).fill(null) });

    await saveCloudCycle(db, 'user-1', newCycle({ workspaceId: 'winter' }));

    assert.equal(db.writes.get('cloudCycles/cycle-1').workspaceId, 'winter');
  });

  it('rejects a new Winter cycle once Winter fills its own cap', async () => {
    const db = createDb({ existingWorkspaces: Array(CLOUD_CYCLE_QUOTA_BY_WORKSPACE.winter).fill('winter') });

    await assert.rejects(
      () => saveCloudCycle(db, 'user-1', newCycle({ workspaceId: 'winter' })),
      (error) => error.code === 'CLOUD_QUOTA_EXCEEDED',
    );
    assert.equal(db.writes.size, 0);
  });

  it('rejects moving an existing cycle to another workspace', async () => {
    const db = createDb({ existingCycle: { userId: 'user-1', workspaceId: 'severe' } });

    await assert.rejects(
      () => saveCloudCycle(db, 'user-1', newCycle({ workspaceId: 'winter' })),
      (error) => error.code === 'CLOUD_CYCLE_WORKSPACE_CONFLICT',
    );
    assert.equal(db.writes.size, 0);
  });

  it('overwrites a legacy cycle with no workspaceId when the save says severe', async () => {
    const db = createDb({ existingCycle: { userId: 'user-1' } });

    await saveCloudCycle(db, 'user-1', newCycle({ workspaceId: 'severe' }));

    assert.equal(db.writes.get('cloudCycles/cycle-1').workspaceId, 'severe');
  });

  it('rejects an existing cycle owned by another account before writing', async () => {
    const db = createDb({ existingCycle: { userId: 'other-user' } });

    await assert.rejects(
      () => saveCloudCycle(db, 'user-1', {
        id: 'cycle-1',
        label: 'Cycle 1',
        cycleDate: '2026-08-09',
        payloadJson: '{}',
        payloadBytes: 2,
        metadata: { id: 'cycle-1', userId: 'user-1' },
      }),
      (error) => error.code === 'CLOUD_CYCLE_OWNERSHIP_CONFLICT',
    );
    assert.equal(db.writes.size, 0);
  });

  it('overwrites an existing cycle owned by the same account', async () => {
    const db = createDb({ existingCycle: { userId: 'user-1' } });
    const payloadJson = '{"forecast":"updated"}';

    await saveCloudCycle(db, 'user-1', {
      id: 'cycle-1',
      label: 'Updated cycle',
      cycleDate: '2026-08-10',
      payloadJson,
      payloadBytes: getPayloadBytes(payloadJson),
      metadata: { id: 'cycle-1', userId: 'user-1' },
    });

    assert.equal(db.queries.length, 0);
    assert.deepEqual(db.writes.get('cloudCycles/cycle-1'), {
      id: 'cycle-1',
      userId: 'user-1',
      label: 'Updated cycle',
      cycleDate: '2026-08-10',
      payloadBytes: getPayloadBytes(payloadJson),
    });
    assert.deepEqual(db.writes.get('cloudCycles/cycle-1/payload/payload'), {
      payloadJson,
      payloadBytes: getPayloadBytes(payloadJson),
    });
  });
});

describe('cloud-cycle legacy Severe payloads', () => {
  const legacySeverePayload = JSON.stringify({
    version: '1.0.0',
    type: 'forecast-cycle',
    timestamp: '2026-09-08T00:00:00.000Z',
    forecastCycle: { days: {}, currentDay: 1, cycleDate: '2026-09-08' },
    mapView: { center: [-98, 39], zoom: 4 },
  });

  it('accepts an untagged Severe save without metadata workspaceId', () => {
    const cycle = readCloudCycleRequest({
      id: 'cycle-legacy',
      userId: 'user-1',
      label: 'Legacy Severe',
      cycleDate: '2026-09-08',
      payloadJson: legacySeverePayload,
      metadata: { id: 'cycle-legacy', userId: 'user-1' },
    }, 'user-1');
    assert.ok(cycle);
    assert.equal(cycle.payloadJson, legacySeverePayload);
  });

  it('accepts a Severe envelope whose metadata workspaceId matches', () => {
    const payloadJson = JSON.stringify({ schemaVersion: 1, workspaceId: 'severe', forecast: JSON.parse(legacySeverePayload) });
    const cycle = readCloudCycleRequest({
      id: 'cycle-severe',
      userId: 'user-1',
      label: 'Severe envelope',
      cycleDate: '2026-09-08',
      payloadJson,
      metadata: { id: 'cycle-severe', userId: 'user-1', workspaceId: 'severe' },
    }, 'user-1');
    assert.ok(cycle);
  });
});

describe('cloud-cycle Winter payloads', () => {
  const winterPayload = JSON.stringify({
    schemaVersion: 1,
    workspaceId: 'winter',
    forecast: {
      discussion: '',
      amountUnit: 'inches',
      windows: [],
      layers: [],
      areas: [],
      timeline: [],
    },
  });
  const request = (metadata, payloadJson = winterPayload) => ({
    id: 'cycle-winter',
    userId: 'user-1',
    label: 'Winter cycle',
    cycleDate: '2026-12-21',
    payloadJson,
    metadata: { id: 'cycle-winter', userId: 'user-1', ...metadata },
  });

  it('accepts a valid Winter envelope whose metadata names winter', () => {
    const cycle = readCloudCycleRequest(request({ workspaceId: 'winter' }), 'user-1');
    assert.ok(cycle);
    assert.equal(cycle.metadata.workspaceId, 'winter');
  });

  it('rejects a Winter envelope whose metadata omits or changes the workspace', () => {
    assert.equal(readCloudCycleRequest(request({}), 'user-1'), null);
    assert.equal(readCloudCycleRequest(request({ workspaceId: 'severe' }), 'user-1'), null);
  });

  it('rejects a Winter payload that is not a valid Winter envelope', () => {
    const invalid = JSON.stringify({ schemaVersion: 1, workspaceId: 'winter', forecast: { discussion: 1 } });
    assert.equal(readCloudCycleRequest(request({ workspaceId: 'winter' }, invalid), 'user-1'), null);
  });

  it('keeps the 750 KB payload limit for every cloud payload, Winter included', () => {
    const oversized = JSON.stringify({
      schemaVersion: 1,
      workspaceId: 'winter',
      forecast: { discussion: '', amountUnit: 'inches', windows: [], layers: [], areas: [], timeline: [], padding: 'x'.repeat(750001) },
    });
    assert.equal(readCloudCycleRequest(request({ workspaceId: 'winter' }, oversized), 'user-1'), null);
  });
});
