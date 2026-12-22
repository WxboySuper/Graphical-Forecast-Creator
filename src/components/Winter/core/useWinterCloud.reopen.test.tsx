/**
 * Winter cloud reopen tests. They run the real cloud-cycle hook so the open copy's
 * identity is what survives a workspace remount (a layout switch or a reload). A save
 * after that must update the open copy, not file a second one.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { useAuth } from '../../../auth/AuthProvider';
import { useEntitlement } from '../../../billing/EntitlementProvider';
import { saveCloudCycle, listCloudCycles, subscribeToCloudCycles } from '../../../lib/cloudCyclesService';
import { readLocalTestAccount } from '../../../lib/localTestAccount';
import type { CloudCycleMetadata, CloudOperationResult } from '../../../types/cloudCycles';
import winterReducer from '../../../store/winterSlice';
import { createInitialWinterForecast } from '../../../types/winter';
import { CLOUD_CYCLE_META_KEY, CLOUD_CYCLE_PAYLOAD_KEY, getCloudSessionStorageKey } from '../../../utils/cloudSessionStorage';
import { serializeWinterWorkspace } from '../../../utils/forecastWorkspacePersistenceAdapter';
import { useWinterCloud } from './useWinterCloud';

jest.mock('../../../auth/AuthProvider', () => ({ useAuth: jest.fn() }));
jest.mock('../../../billing/EntitlementProvider', () => ({ useEntitlement: jest.fn() }));
jest.mock('../../../lib/cloudCyclesService', () => ({
  saveCloudCycle: jest.fn(),
  loadCloudCycle: jest.fn(),
  deleteCloudCycle: jest.fn(),
  renameCloudCycle: jest.fn(),
  listCloudCycles: jest.fn(),
  subscribeToCloudCycles: jest.fn(),
}));
jest.mock('../../../lib/localTestAccount', () => ({ readLocalTestAccount: jest.fn() }));
jest.mock('../../../utils/productMetrics', () => ({ queueProductMetric: jest.fn() }));
jest.mock('../../../lib/telemetry', () => ({ trackEvent: jest.fn() }));

const USER_ID = 'user-1';
const OPEN_COPY_ID = 'cycle-open';
const openCopyMetadata: CloudCycleMetadata = {
  id: OPEN_COPY_ID,
  userId: USER_ID,
  workspaceId: 'winter',
  label: 'Opened storm',
  cycleDate: '2026-12-22',
  createdAt: '',
  updatedAt: '',
  forecastDays: 0,
  totalOutlooks: 0,
  totalFeatures: 0,
  isReadOnly: false,
};

const buildStore = () => configureStore({ reducer: { winter: winterReducer } });
const wrapperFor = (store: ReturnType<typeof buildStore>) =>
  ({ children }: { children: React.ReactNode }) => <Provider store={store}>{children}</Provider>;

const stagedKey = (baseKey: typeof CLOUD_CYCLE_PAYLOAD_KEY | typeof CLOUD_CYCLE_META_KEY) =>
  getCloudSessionStorageKey({ baseKey, scope: { userId: USER_ID, workspaceId: 'winter' } });

/** Stages a Cloud Library handoff for the Winter workspace, as the Cloud Library does before navigating. */
const stageOpenCopy = () => {
  const forecast = { ...createInitialWinterForecast(), title: 'Opened storm' };
  sessionStorage.setItem(stagedKey(CLOUD_CYCLE_PAYLOAD_KEY), JSON.stringify(serializeWinterWorkspace(forecast)));
  sessionStorage.setItem(stagedKey(CLOUD_CYCLE_META_KEY), JSON.stringify({ id: OPEN_COPY_ID, label: 'Opened storm' }));
};

describe('useWinterCloud after the workspace remounts', () => {
  const notify = jest.fn();
  const replaceStoredForecast = jest.fn();

  beforeEach(() => {
    sessionStorage.clear();
    jest.clearAllMocks();
    jest.mocked(useAuth).mockReturnValue({ user: { uid: USER_ID }, status: 'authenticated' } as unknown as ReturnType<typeof useAuth>);
    jest.mocked(useEntitlement).mockReturnValue({ premiumActive: true, effectiveSource: 'stripe' } as unknown as ReturnType<typeof useEntitlement>);
    jest.mocked(readLocalTestAccount).mockReturnValue(null);
    jest.mocked(listCloudCycles).mockResolvedValue({ success: true, data: [] });
    jest.mocked(subscribeToCloudCycles).mockImplementation(({ onUpdate }) => {
      onUpdate([openCopyMetadata]);
      return () => undefined;
    });
    jest.mocked(saveCloudCycle).mockResolvedValue({ success: true, data: OPEN_COPY_ID });
  });

  it('updates the open cloud copy on save after a layout switch remounts the workspace', async () => {
    const store = buildStore();
    stageOpenCopy();
    const wrapper = wrapperFor(store);
    const hookArgs = { userId: USER_ID, enabled: true, replaceStoredForecast, notify };

    const before = renderHook(() => useWinterCloud(hookArgs), { wrapper });
    expect(replaceStoredForecast).toHaveBeenCalledTimes(1);
    before.unmount();

    const after = renderHook(() => useWinterCloud(hookArgs), { wrapper });
    await act(async () => { await after.result.current.saveToCloud(); });

    expect(saveCloudCycle).toHaveBeenCalledWith(expect.objectContaining({ existingId: OPEN_COPY_ID }));
  });

  it('updates a copy saved from the editor after a layout switch, instead of filing another', async () => {
    const store = buildStore();
    const wrapper = wrapperFor(store);
    const hookArgs = { userId: USER_ID, enabled: true, replaceStoredForecast, notify };

    const before = renderHook(() => useWinterCloud(hookArgs), { wrapper });
    await act(async () => { await before.result.current.saveToCloud(); });
    expect(saveCloudCycle).toHaveBeenLastCalledWith(expect.objectContaining({ existingId: undefined }));
    before.unmount();

    const after = renderHook(() => useWinterCloud(hookArgs), { wrapper });
    await act(async () => { await after.result.current.saveToCloud(); });

    expect(saveCloudCycle).toHaveBeenLastCalledWith(expect.objectContaining({ existingId: OPEN_COPY_ID }));
  });

  it('files a new copy after the forecast is replaced and the open copy is forgotten', async () => {
    const store = buildStore();
    const wrapper = wrapperFor(store);
    const hookArgs = { userId: USER_ID, enabled: true, replaceStoredForecast, notify };
    stageOpenCopy();

    const before = renderHook(() => useWinterCloud(hookArgs), { wrapper });
    act(() => before.result.current.forgetCloudCopy());
    before.unmount();

    const after = renderHook(() => useWinterCloud(hookArgs), { wrapper });
    await act(async () => { await after.result.current.saveToCloud(); });

    expect(saveCloudCycle).toHaveBeenLastCalledWith(expect.objectContaining({ existingId: undefined }));
  });

  it('files a new copy when the recorded copy was deleted since it was opened', async () => {
    const store = buildStore();
    stageOpenCopy();
    const wrapper = wrapperFor(store);
    const hookArgs = { userId: USER_ID, enabled: true, replaceStoredForecast, notify };
    const before = renderHook(() => useWinterCloud(hookArgs), { wrapper });
    before.unmount();
    jest.mocked(subscribeToCloudCycles).mockImplementation(({ onUpdate }) => {
      onUpdate([]);
      return () => undefined;
    });

    const after = renderHook(() => useWinterCloud(hookArgs), { wrapper });
    await act(async () => { await after.result.current.saveToCloud(); });

    expect(saveCloudCycle).toHaveBeenLastCalledWith(expect.objectContaining({ existingId: undefined }));
  });

  it('keeps the copy id when a save started before a layout switch finishes after it', async () => {
    const store = buildStore();
    const wrapper = wrapperFor(store);
    const hookArgs = { userId: USER_ID, enabled: true, replaceStoredForecast, notify };
    let finishSave: (value: CloudOperationResult<string>) => void = () => undefined;
    jest.mocked(saveCloudCycle).mockImplementation(() => new Promise((resolve) => { finishSave = resolve; }));

    const before = renderHook(() => useWinterCloud(hookArgs), { wrapper });
    let inFlight: Promise<void> = Promise.resolve();
    act(() => { inFlight = before.result.current.saveToCloud(); });
    await waitFor(() => expect(saveCloudCycle).toHaveBeenCalledTimes(1));
    before.unmount();
    await act(async () => {
      finishSave({ success: true, data: OPEN_COPY_ID });
      await inFlight;
    });

    jest.mocked(saveCloudCycle).mockResolvedValue({ success: true, data: OPEN_COPY_ID });
    const after = renderHook(() => useWinterCloud(hookArgs), { wrapper });
    await act(async () => { await after.result.current.saveToCloud(); });

    expect(saveCloudCycle).toHaveBeenLastCalledWith(expect.objectContaining({ existingId: OPEN_COPY_ID }));
  });

  it('files a new copy only when no cloud copy was opened', async () => {
    const store = buildStore();
    const { result } = renderHook(() => useWinterCloud({ userId: USER_ID, enabled: true, replaceStoredForecast, notify }), { wrapper: wrapperFor(store) });

    await act(async () => { await result.current.saveToCloud(); });

    expect(saveCloudCycle).toHaveBeenCalledWith(expect.objectContaining({ existingId: undefined }));
  });
});
