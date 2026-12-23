/**
 * Firestore cloud cycle service mutation tests.
 * Verifies metadata-only ownership checks during save, rename, and delete
 * mutations without downloading payload subcollection documents.
 */
import type { GFCForecastSaveData } from '../types/outlooks';
import type { CycleMetadata } from '../types/workflow';
import {
  createCloudCyclePayloadStorage,
  deleteCloudCycle,
  loadCloudCycle,
  renameCloudCycle,
  saveCloudCycle,
} from './cloudCyclesService';

jest.mock('./betaApi', () => ({
  fetchBetaApi: jest.fn(),
  isBetaClerkD1Mode: () => false,
  isBetaSessionInitializing: () => false,
}));
jest.mock('./firebase', () => ({ db: { name: 'db' } }));
jest.mock('../auth/firebaseAuthBackend', () => ({
  firebaseAuthBackend: {
    getToken: jest.fn(async () => 'firebase-token'),
  },
}));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn((...parts: unknown[]) => ({ kind: 'collection', parts })),
  deleteDoc: jest.fn(async () => undefined),
  doc: jest.fn((...parts: unknown[]) => ({ kind: 'doc', parts })),
  getDoc: jest.fn(),
  getDocs: jest.fn(),
  onSnapshot: jest.fn(),
  query: jest.fn((value) => value),
  setDoc: jest.fn(async () => undefined),
  where: jest.fn(),
}));

const {
  deleteDoc: mockDeleteDoc,
  getDoc: mockGetDoc,
  setDoc: mockSetDoc,
} = jest.requireMock('firebase/firestore') as Record<string, jest.Mock>;

interface MockRef {
  kind: 'collection' | 'doc';
  parts: unknown[];
}

const isMockRef = (value: unknown): value is MockRef => {
  if (typeof value !== 'object' || value === null) return false;
  return 'parts' in value;
};

const flattenRefPath = (ref: unknown): string[] => {
  if (!isMockRef(ref)) return [];
  return ref.parts.flatMap((part) => {
    if (typeof part === 'string') return [part];
    return isMockRef(part) ? flattenRefPath(part) : [];
  });
};

const createNearLimitPayload = (): GFCForecastSaveData => {
  const ring = Array.from({ length: 200 }, (_, index) => {
    const angle = (index / 200) * Math.PI * 2;
    return [
      Number((-97.5 + Math.cos(angle) * 2).toFixed(6)),
      Number((35.5 + Math.sin(angle) * 2).toFixed(6)),
    ];
  });
  ring.push(ring[0]);

  const features = Array.from({ length: 155 }, (_, index) => ({
    type: 'Feature' as const,
    id: `feature-${index}`,
    geometry: { type: 'Polygon' as const, coordinates: [ring] },
    properties: { outlookType: 'tornado', probability: '5%', isSignificant: false },
  }));

  return {
    version: '1.0.0',
    type: 'forecast-cycle',
    timestamp: '2026-10-16T00:00:00.000Z',
    forecastCycle: {
      currentDay: 1,
      cycleDate: '2026-10-16',
      days: {
        1: {
          day: 1,
          data: { tornado: [['5%', features]] },
          metadata: { issueDate: '2026-10-16', validDate: '2026-10-16', issuanceTime: '0600' },
        },
      },
    },
  };
};

const workflowMetadataFixture: CycleMetadata = {
  id: 'wf-cycle-1',
  workflowId: 'spc-day1',
  cycleDate: '2026-10-16',
  status: 'in-progress',
  outlookVersions: [{ version: 1, status: 'in-progress', createdAt: '2026-10-16T00:00:00.000Z' }],
  createdAt: '2026-10-16T00:00:00.000Z',
  updatedAt: '2026-10-16T01:00:00.000Z',
};

const originalFetch = globalThis.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  globalThis.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ success: true }),
  })) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

const setupFirestoreHarness = (ownerId: string, cycleId: string, payload: GFCForecastSaveData, hasPayload = true) => {
  const payloadStorage = createCloudCyclePayloadStorage(payload);
  const parentDocData: Record<string, unknown> = {
    id: cycleId,
    userId: ownerId,
    workspaceId: 'severe',
    label: 'Original Label',
    cycleDate: '2026-10-16',
    createdAt: '2026-10-15T12:00:00.000Z',
    updatedAt: '2026-10-15T13:00:00.000Z',
    forecastDays: 1,
    totalOutlooks: 1,
    totalFeatures: 0,
    isReadOnly: false,
    payloadHash: 'persisted-hash-123',
    payloadBytes: payloadStorage.payloadBytes,
    workflowMetadata: workflowMetadataFixture,
  };

  const readPaths: string[] = [];
  let downloadedPayloadBytes = 0;

  mockGetDoc.mockImplementation(async (ref: unknown) => {
    const path = flattenRefPath(ref).join('/');
    readPaths.push(path);
    if (path === `cloudCycles/${cycleId}`) {
      return { id: cycleId, exists: () => true, data: () => parentDocData };
    }
    if (path === `cloudCycles/${cycleId}/payload/payload`) {
      if (!hasPayload) return { id: 'payload', exists: () => false, data: () => undefined };
      downloadedPayloadBytes += payloadStorage.payloadBytes;
      return { id: 'payload', exists: () => true, data: () => payloadStorage };
    }
    return { id: 'missing', exists: () => false, data: () => undefined };
  });

  return {
    parentDocData,
    payloadStorage,
    getReadPaths: () => readPaths,
    getDownloadedPayloadBytes: () => downloadedPayloadBytes,
  };
};

test('Firestore saveCloudCycle update reads only parent metadata and downloads zero payload bytes', async () => {
  const payload = createNearLimitPayload();
  const harness = setupFirestoreHarness('user-1', 'cycle-1', payload);
  expect(harness.payloadStorage.payloadBytes).toBeGreaterThan(700_000);
  expect(harness.payloadStorage.payloadBytes).toBeLessThan(750_000);

  const result = await saveCloudCycle({
    userId: 'user-1',
    label: 'Updated Label',
    cycleDate: '2026-10-16',
    stats: { forecastDays: 1, totalOutlooks: 2, totalFeatures: 3 },
    payload,
    existingId: 'cycle-1',
  });

  expect(result).toEqual({ success: true, data: 'cycle-1' });
  expect(harness.getReadPaths()).toEqual(['cloudCycles/cycle-1']);
  expect(harness.getDownloadedPayloadBytes()).toBe(0);

  const fetchMock = globalThis.fetch as jest.Mock;
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const postedBody = JSON.parse(String(fetchMock.mock.calls[0][1].body)) as {
    metadata: { createdAt: string; label: string };
  };
  expect(postedBody.metadata.createdAt).toBe('2026-10-15T12:00:00.000Z');
  expect(postedBody.metadata.label).toBe('Updated Label');
});

test.each([
  {
    name: 'saveCloudCycle rejects updates to another user cycle without reading payload',
    invoke: (payload: GFCForecastSaveData) =>
      saveCloudCycle({
        userId: 'attacker-2',
        label: 'Hijacked',
        cycleDate: '2026-10-16',
        stats: { forecastDays: 1, totalOutlooks: 1, totalFeatures: 0 },
        payload,
        existingId: 'cycle-1',
      }),
    expectedResult: { success: false, error: 'Cloud cycle not found' },
    expectedReads: ['cloudCycles/cycle-1'],
    getWriteMock: () => globalThis.fetch as jest.Mock,
  },
  {
    name: 'renameCloudCycle rejects another user cycle without reading payload or writing',
    invoke: () =>
      renameCloudCycle({
        userId: 'attacker-2',
        cycleId: 'cycle-1',
        newLabel: 'Unauthorized Rename',
      }),
    expectedResult: { success: false, error: 'Cloud cycle not found' },
    expectedReads: ['cloudCycles/cycle-1', 'userSettings/attacker-2'],
    getWriteMock: () => mockSetDoc,
  },
  {
    name: 'deleteCloudCycle skips deletion for another user cycle without reading payload',
    invoke: () =>
      deleteCloudCycle({
        userId: 'attacker-2',
        cycleId: 'cycle-1',
      }),
    expectedResult: { success: false, error: 'Cloud cycle not found' },
    expectedReads: ['cloudCycles/cycle-1', 'userSettings/attacker-2'],
    getWriteMock: () => mockDeleteDoc,
  },
])('Firestore $name', async ({ invoke, expectedResult, expectedReads, getWriteMock }) => {
  const payload = createNearLimitPayload();
  const harness = setupFirestoreHarness('owner-1', 'cycle-1', payload);

  const result = await invoke(payload);

  expect(result).toEqual(expectedResult);
  expect(harness.getReadPaths()).toEqual(expectedReads);
  expect(harness.getDownloadedPayloadBytes()).toBe(0);
  expect(getWriteMock()).not.toHaveBeenCalled();
});

test('Firestore renameCloudCycle reads only parent metadata and preserves payloadBytes, payloadHash, and workflowMetadata', async () => {
  const payload = createNearLimitPayload();
  const harness = setupFirestoreHarness('user-1', 'cycle-1', payload);

  const result = await renameCloudCycle({
    userId: 'user-1',
    cycleId: 'cycle-1',
    newLabel: 'Renamed Outlook',
  });

  expect(result).toEqual({ success: true });
  expect(harness.getReadPaths()).toEqual(['cloudCycles/cycle-1']);
  expect(harness.getDownloadedPayloadBytes()).toBe(0);
  expect(mockSetDoc).toHaveBeenCalledTimes(1);

  const [writtenRef, writtenDoc] = mockSetDoc.mock.calls[0] as [unknown, Record<string, unknown>];
  expect(flattenRefPath(writtenRef).join('/')).toBe('cloudCycles/cycle-1');
  expect(writtenDoc).toMatchObject({
    id: 'cycle-1',
    userId: 'user-1',
    label: 'Renamed Outlook',
    createdAt: '2026-10-15T12:00:00.000Z',
    payloadBytes: harness.payloadStorage.payloadBytes,
    payloadHash: 'persisted-hash-123',
    workflowMetadata: workflowMetadataFixture,
  });
  expect(writtenDoc.updatedAt).not.toBe('2026-10-15T13:00:00.000Z');
});

test('Firestore renameCloudCycle restores payload size and hash from payload for legacy metadata', async () => {
  const payload = createNearLimitPayload();
  const harness = setupFirestoreHarness('user-1', 'cycle-1', payload);
  delete harness.parentDocData.payloadBytes;
  delete harness.parentDocData.payloadHash;

  const result = await renameCloudCycle({ userId: 'user-1', cycleId: 'cycle-1', newLabel: 'Renamed Legacy Cycle' });

  expect(result).toEqual({ success: true });
  expect(harness.getReadPaths()).toEqual(['cloudCycles/cycle-1', 'cloudCycles/cycle-1/payload/payload']);
  expect(harness.getDownloadedPayloadBytes()).toBe(harness.payloadStorage.payloadBytes);
  const writtenDoc = mockSetDoc.mock.calls[0]?.[1] as Record<string, unknown>;
  expect(writtenDoc.payloadBytes).toBe(harness.payloadStorage.payloadBytes);
  expect(writtenDoc.payloadHash).toEqual(expect.any(String));
  expect(writtenDoc.payloadHash).not.toBe('');
});

test('Firestore renameCloudCycle omits an unavailable legacy hash instead of writing undefined', async () => {
  const harness = setupFirestoreHarness('user-1', 'cycle-1', createNearLimitPayload(), false);
  delete harness.parentDocData.payloadBytes;
  delete harness.parentDocData.payloadHash;

  const result = await renameCloudCycle({ userId: 'user-1', cycleId: 'cycle-1', newLabel: 'Renamed Incomplete Legacy Cycle' });

  expect(result).toEqual({ success: true });
  const writtenDoc = mockSetDoc.mock.calls[0]?.[1] as Record<string, unknown>;
  expect(Object.hasOwn(writtenDoc, 'payloadHash')).toBe(false);
  expect(Object.values(writtenDoc).every((value) => value !== undefined)).toBe(true);
});

test('Firestore deleteCloudCycle reads only parent metadata before deleting payload and parent documents', async () => {
  const payload = createNearLimitPayload();
  const harness = setupFirestoreHarness('user-1', 'cycle-1', payload);

  const result = await deleteCloudCycle({
    userId: 'user-1',
    cycleId: 'cycle-1',
  });

  expect(result).toEqual({ success: true });
  expect(harness.getReadPaths()).toEqual(['cloudCycles/cycle-1', 'userSettings/user-1']);
  expect(harness.getDownloadedPayloadBytes()).toBe(0);
  expect(mockDeleteDoc.mock.calls.map(([ref]) => flattenRefPath(ref).join('/'))).toEqual([
    'cloudCycles/cycle-1/payload/payload',
    'cloudCycles/cycle-1',
  ]);
});

test('Firestore loadCloudCycle still reads and validates the full payload subcollection document', async () => {
  const payload = createNearLimitPayload();
  const harness = setupFirestoreHarness('user-1', 'cycle-1', payload);

  const result = await loadCloudCycle({
    userId: 'user-1',
    cycleId: 'cycle-1',
  });

  expect(result.success).toBe(true);
  expect(result.data?.payload).toEqual(payload);
  expect(harness.getReadPaths()).toEqual([
    'cloudCycles/cycle-1',
    'cloudCycles/cycle-1/payload/payload',
  ]);
  expect(harness.getDownloadedPayloadBytes()).toBe(harness.payloadStorage.payloadBytes);
});
