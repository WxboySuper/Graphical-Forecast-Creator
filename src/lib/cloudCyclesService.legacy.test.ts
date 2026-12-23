/** Delete and rename of pre-Phase 4 cycles stored in the user-settings document (#2298). */
import { deleteDoc, getDoc, getDocs, onSnapshot, updateDoc } from 'firebase/firestore';
import { deleteCloudCycle, renameCloudCycle, subscribeToCloudCycles } from './cloudCyclesService';

jest.mock('firebase/firestore', () => ({
  collection: jest.fn((...parts: unknown[]) => ({ parts })),
  doc: jest.fn((...parts: unknown[]) => ({ parts })),
  getDoc: jest.fn(),
  deleteDoc: jest.fn(),
  updateDoc: jest.fn(),
  deleteField: jest.fn(() => 'DELETE_FIELD'),
  getDocs: jest.fn(),
  onSnapshot: jest.fn(),
  query: jest.fn((value: unknown) => value),
  where: jest.fn(),
}));
jest.mock('./firebase', () => ({ db: { name: 'db' } }));

const record = {
  userId: 'user-1', label: 'Old', cycleDate: '2026-05-01',
  payload: { version: '1.0.0', type: 'forecast-cycle', timestamp: '2026-05-01T00:00:00.000Z', forecastCycle: { currentDay: 1, cycleDate: '2026-05-01', days: {} } },
};

/** No hosted document; the user-settings document holds the given legacy store. */
const mockLegacyStore = (cloudCycles: unknown) => {
  (getDoc as jest.Mock).mockImplementation(async (ref: { parts: unknown[] }) =>
    ref.parts[1] === 'userSettings'
      ? { exists: () => true, data: () => ({ cloudCycles }) }
      : { exists: () => false, data: () => undefined });
};

beforeEach(() => jest.clearAllMocks());

test('deleting the only legacy cycle removes the legacy field', async () => {
  mockLegacyStore({ 'cycle-a': record });
  await expect(deleteCloudCycle({ userId: 'user-1', cycleId: 'cycle-a' })).resolves.toEqual({ success: true });
  expect(updateDoc).toHaveBeenCalledWith(expect.anything(), { cloudCycles: 'DELETE_FIELD' });
});

test.each([
  ['an object store', { 'cycle-a': record, 'cycle-b': record }],
  ['a string store', JSON.stringify({ 'cycle-a': record, 'cycle-b': record })],
])('deleting one of several legacy cycles in %s reports failure and writes nothing', async (_name, store) => {
  mockLegacyStore(store);
  const result = await deleteCloudCycle({ userId: 'user-1', cycleId: 'cycle-a' });
  expect(result.success).toBe(false);
  expect(result.error).toMatch(/older cloud copy/i);
  expect(updateDoc).not.toHaveBeenCalled();
  expect(deleteDoc).not.toHaveBeenCalled();
});

test('deleting a cycle that does not exist does not report success', async () => {
  mockLegacyStore(undefined);
  await expect(deleteCloudCycle({ userId: 'user-1', cycleId: 'missing' }))
    .resolves.toEqual({ success: false, error: 'Cloud cycle not found' });
});

test('renaming a legacy cycle explains why it cannot be renamed', async () => {
  mockLegacyStore({ 'cycle-a': record });
  const result = await renameCloudCycle({ userId: 'user-1', cycleId: 'cycle-a', newLabel: 'New' });
  expect(result.success).toBe(false);
  expect(result.error).toMatch(/older cloud copy/i);
});

test('a legacy cycle is still found when the rules deny reading the missing hosted document', async () => {
  (getDoc as jest.Mock).mockImplementation(async (ref: { parts: unknown[] }) => {
    if (ref.parts[1] !== 'userSettings') throw Object.assign(new Error('denied'), { code: 'permission-denied' });
    return { exists: () => true, data: () => ({ cloudCycles: { 'cycle-a': record } }) };
  });
  await expect(deleteCloudCycle({ userId: 'user-1', cycleId: 'cycle-a' })).resolves.toEqual({ success: true });
});

test('an inherited object key is not treated as a legacy cycle', async () => {
  mockLegacyStore({ 'cycle-a': record });
  await expect(deleteCloudCycle({ userId: 'user-1', cycleId: 'constructor' }))
    .resolves.toEqual({ success: false, error: 'Cloud cycle not found' });
  expect(updateDoc).not.toHaveBeenCalled();
});

test('a blocked legacy delete leaves the hosted copy untouched', async () => {
  (getDoc as jest.Mock).mockImplementation(async (ref: { parts: unknown[] }) => ({
    exists: () => true,
    data: () => (ref.parts[1] === 'userSettings' ? { cloudCycles: { 'cycle-a': record, 'cycle-b': record } } : record),
  }));
  const result = await deleteCloudCycle({ userId: 'user-1', cycleId: 'cycle-a' });
  expect(result.success).toBe(false);
  expect(deleteDoc).not.toHaveBeenCalled();
});

test('a hidden legacy entry does not blame other listed copies when it blocks the delete', async () => {
  // 'cycle-bad' is stored but does not normalize, so the library never lists it.
  mockLegacyStore({ 'cycle-a': record, 'cycle-bad': 'not a cycle' });
  const result = await deleteCloudCycle({ userId: 'user-1', cycleId: 'cycle-a' });
  expect(result.success).toBe(false);
  expect(result.error).not.toMatch(/other older copies/i);
  expect(result.error).toMatch(/cannot (see|show)/i);
  expect(updateDoc).not.toHaveBeenCalled();
});

test('a legacy read issued while the hosted delete is in flight does not list the deleted cycle again', async () => {
  // Fake Firestore: the hosted parent delete fires a snapshot before the legacy field is cleared.
  const hostedDoc = {
    id: 'cycle-a', userId: 'user-1', label: 'Old', cycleDate: '2026-05-01',
    createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-01T00:00:00.000Z',
    forecastDays: 1, totalOutlooks: 0, totalFeatures: 0, isReadOnly: false,
    payloadHash: 'persisted-hash-123', payloadBytes: 10,
  };
  let hosted: typeof hostedDoc | null = hostedDoc;
  let legacyStore: Record<string, unknown> | undefined = { 'cycle-a': record };
  const listCycleDocs = () => (hosted ? [{ id: 'cycle-a', data: () => hosted }] : []);
  let onSnapshotNext: ((snapshot: { docs: unknown[] }) => void) | undefined;
  (onSnapshot as jest.Mock).mockImplementation((_query: unknown, next: typeof onSnapshotNext) => {
    onSnapshotNext = next;
    return jest.fn();
  });
  (getDocs as jest.Mock).mockImplementation(async () => ({ docs: listCycleDocs() }));
  (getDoc as jest.Mock).mockImplementation(async (ref: { parts: unknown[] }) => {
    if (ref.parts[1] === 'userSettings') return { exists: () => true, data: () => ({ cloudCycles: legacyStore }) };
    return hosted ? { exists: () => true, data: () => hosted } : { exists: () => false, data: () => undefined };
  });
  (deleteDoc as jest.Mock).mockImplementation(async (ref: { parts: unknown[] }) => {
    if (ref.parts.at(-1) !== 'cycle-a') return;
    hosted = null;
    onSnapshotNext?.({ docs: listCycleDocs() });
  });
  (updateDoc as jest.Mock).mockImplementation(async () => { legacyStore = undefined; });

  const updates: Array<Array<{ id: string }>> = [];
  const stop = subscribeToCloudCycles({ userId: 'user-1', onUpdate: (cycles) => updates.push(cycles), onError: jest.fn() });
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  onSnapshotNext?.({ docs: listCycleDocs() });
  await flush();
  expect(updates.at(-1)?.map((cycle) => cycle.id)).toEqual(['cycle-a']);

  await expect(deleteCloudCycle({ userId: 'user-1', cycleId: 'cycle-a' })).resolves.toEqual({ success: true });
  await flush();
  await flush();

  expect(updates.at(-1)?.map((cycle) => cycle.id)).toEqual([]);
  stop();
});
