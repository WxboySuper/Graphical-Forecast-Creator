jest.mock('./betaApi', () => ({
  fetchBetaApi: jest.fn(),
  isBetaClerkD1Mode: () => true,
}));
jest.mock('./firebase', () => ({ db: null }));
jest.mock('firebase/firestore', () => ({}));

import { fetchBetaApi } from './betaApi';
import {
  deleteCloudCycle,
  listCloudCycles,
  loadCloudCycle,
  renameCloudCycle,
  saveCloudCycle,
} from './cloudCyclesService';
import type { GFCForecastSaveData } from '../types/outlooks';

const fetchBetaApiMock = fetchBetaApi as jest.MockedFunction<typeof fetchBetaApi>;

const cycle = (id: string) => ({
  id, userId: 'clerk-user', label: id, cycleDate: '2026-10-16',
  createdAt: '2026-10-16T00:00:00.000Z', updatedAt: '2026-10-16T00:00:00.000Z',
  metadata: { id, userId: 'clerk-user', label: id, cycleDate: '2026-10-16', createdAt: '2026-10-16T00:00:00.000Z', updatedAt: '2026-10-16T00:00:00.000Z' },
});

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

const response = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;

const formatBetaApiCall = ([path, init]: [string, RequestInit?]): string =>
  `${init?.method ?? 'GET'} ${path}`;

const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const parsePostedCycle = (body: BodyInit | null | undefined) =>
  JSON.parse(String(body ?? '{}')) as {
    id: string;
    label?: string;
    updateOnly?: boolean;
    metadata: { createdAt?: unknown; updatedAt?: unknown };
  };

const expectUpdateOnlySavePayloads = (expectedLabels: string[]) => {
  const postedCycles = fetchBetaApiMock.mock.calls.map(([, init]) => parsePostedCycle(init?.body));
  expect(postedCycles.map(({ label }) => label)).toEqual(expectedLabels);
  postedCycles.forEach((posted) => {
    expect(posted.id).toBe('cycle-1');
    expect(posted.updateOnly).toBe(true);
    expect(posted.metadata.createdAt).toEqual(expect.stringMatching(ISO_TIMESTAMP_PATTERN));
    expect(posted.metadata.updatedAt).toEqual(expect.stringMatching(ISO_TIMESTAMP_PATTERN));
  });
};

const setupBetaSaveHarness = (largePayload: GFCForecastSaveData, storedPayloadBytes: number) => {
  let downloadedPayloadBytes = 0;

  fetchBetaApiMock.mockImplementation(async (path, init) => {
    const requestKey = formatBetaApiCall([path, init]);
    if (requestKey === 'POST /api/cloud-cycles') {
      const parsedBody = parsePostedCycle(init?.body);
      return response({ success: true, data: parsedBody.id });
    }
    if (requestKey.startsWith('GET /api/cloud-cycles/')) {
      downloadedPayloadBytes += storedPayloadBytes;
      return response({ cycle: { ...cycle('cycle-1'), payload: largePayload } });
    }
    throw new Error(`Unexpected request: ${requestKey}`);
  });

  return {
    getDownloadedPayloadBytes: () => downloadedPayloadBytes,
  };
};

beforeEach(() => {
  jest.clearAllMocks();
});

test('lists every beta cloud-cycle page before sorting the result', async () => {
  fetchBetaApiMock
    .mockResolvedValueOnce(response({ cycles: [cycle('cycle-2')], nextPage: 1 }))
    .mockResolvedValueOnce(response({ cycles: [cycle('cycle-1')], nextPage: null }));

  const result = await listCloudCycles({ userId: 'clerk-user' });

  expect(result.success).toBe(true);
  expect(result.data?.map(({ id }) => id)).toEqual(['cycle-2', 'cycle-1']);
  expect(fetchBetaApiMock.mock.calls.map(([path]) => path)).toEqual([
    '/api/cloud-cycles?page=0',
    '/api/cloud-cycles?page=1',
  ]);
});

test('beta saveCloudCycle sends only POST with updateOnly and valid ISO timestamps without pre-reading payload bytes', async () => {
  const largePayload = createNearLimitPayload();
  const storedPayloadBytes = new TextEncoder().encode(JSON.stringify(largePayload)).length;
  expect(storedPayloadBytes).toBeGreaterThan(700_000);
  expect(storedPayloadBytes).toBeLessThan(750_000);

  const harness = setupBetaSaveHarness(largePayload, storedPayloadBytes);

  const firstSave = await saveCloudCycle({
    userId: 'clerk-user',
    label: 'Initial Save',
    cycleDate: '2026-10-16',
    stats: { forecastDays: 1, totalOutlooks: 1, totalFeatures: 0 },
    payload: largePayload,
    existingId: 'cycle-1',
  });
  const secondSave = await saveCloudCycle({
    userId: 'clerk-user',
    label: 'Auto-Save Update',
    cycleDate: '2026-10-16',
    stats: { forecastDays: 1, totalOutlooks: 1, totalFeatures: 0 },
    payload: largePayload,
    existingId: 'cycle-1',
  });

  expect(firstSave).toEqual({ success: true, data: 'cycle-1' });
  expect(secondSave).toEqual({ success: true, data: 'cycle-1' });
  expect(harness.getDownloadedPayloadBytes()).toBe(0);
  expectUpdateOnlySavePayloads(['Initial Save', 'Auto-Save Update']);
  expect(fetchBetaApiMock.mock.calls.map(formatBetaApiCall)).toEqual([
    'POST /api/cloud-cycles',
    'POST /api/cloud-cycles',
  ]);
});

test('beta renameCloudCycle and deleteCloudCycle make zero GET payload reads', async () => {
  fetchBetaApiMock
    .mockResolvedValueOnce(response({ success: true }))
    .mockResolvedValueOnce(response({ success: true }));

  const renameResult = await renameCloudCycle({
    userId: 'clerk-user',
    cycleId: 'cycle-1',
    newLabel: 'Renamed Cycle',
  });
  const deleteResult = await deleteCloudCycle({
    userId: 'clerk-user',
    cycleId: 'cycle-1',
  });

  expect(renameResult).toEqual({ success: true });
  expect(deleteResult).toEqual({ success: true });
  expect(fetchBetaApiMock.mock.calls.map(formatBetaApiCall)).toEqual([
    'PATCH /api/cloud-cycles/cycle-1',
    'DELETE /api/cloud-cycles/cycle-1',
  ]);
});

test('beta loadCloudCycle still fetches and validates the full forecast payload', async () => {
  const largePayload = createNearLimitPayload();
  const storedPayloadBytes = new TextEncoder().encode(JSON.stringify(largePayload)).length;
  let downloadedPayloadBytes = 0;

  fetchBetaApiMock.mockImplementationOnce(async () => {
    downloadedPayloadBytes += storedPayloadBytes;
    return response({ cycle: { ...cycle('cycle-1'), payload: largePayload } });
  });

  const result = await loadCloudCycle({ userId: 'clerk-user', cycleId: 'cycle-1' });

  expect(result.success).toBe(true);
  expect(result.data?.payload).toEqual(largePayload);
  expect(downloadedPayloadBytes).toBe(storedPayloadBytes);
  expect(fetchBetaApiMock).toHaveBeenCalledWith('/api/cloud-cycles/cycle-1');
});
