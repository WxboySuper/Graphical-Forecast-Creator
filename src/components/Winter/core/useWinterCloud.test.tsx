/**
 * Winter cloud hook tests. Save and open must go through the shared cloud-cycle
 * service, be premium-gated on save, and consume the Cloud Library handoff once.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { useEntitlement } from '../../../billing/EntitlementProvider';
import { useCloudCycles } from '../../../hooks/useCloudCycles';
import { trackEvent } from '../../../lib/telemetry';
import winterReducer, { setWinterTitle, selectWinterForecast } from '../../../store/winterSlice';
import { createInitialWinterForecast } from '../../../types/winter';
import { getCloudSessionStorageKey, CLOUD_CYCLE_META_KEY, CLOUD_CYCLE_PAYLOAD_KEY } from '../../../utils/cloudSessionStorage';
import { serializeWinterWorkspace } from '../../../utils/forecastWorkspacePersistenceAdapter';
import { getWinterCloudLabel, getWinterCloudStats, getWinterCycleDate, useWinterCloud } from './useWinterCloud';
import type { WinterNotify } from './winterTypes';

jest.mock('../../../billing/EntitlementProvider', () => ({ useEntitlement: jest.fn() }));
jest.mock('../../../hooks/useCloudCycles', () => ({ useCloudCycles: jest.fn() }));
jest.mock('../../../lib/telemetry', () => ({ trackEvent: jest.fn() }));

const USER_ID = 'user-1';

const buildStore = () => configureStore({ reducer: { winter: winterReducer } });

const wrapperFor = (store: ReturnType<typeof buildStore>) =>
  ({ children }: { children: React.ReactNode }) => <Provider store={store}>{children}</Provider>;

const stagedKey = (baseKey: typeof CLOUD_CYCLE_PAYLOAD_KEY | typeof CLOUD_CYCLE_META_KEY) =>
  getCloudSessionStorageKey({ baseKey, scope: { userId: USER_ID, workspaceId: 'winter' } });

const stageCopy = (title: string, meta: unknown = { id: 'cycle-1', label: title }) => {
  const forecast = { ...createInitialWinterForecast(), title };
  sessionStorage.setItem(stagedKey(CLOUD_CYCLE_PAYLOAD_KEY), JSON.stringify(serializeWinterWorkspace(forecast)));
  if (meta !== null) sessionStorage.setItem(stagedKey(CLOUD_CYCLE_META_KEY), JSON.stringify(meta));
  return forecast;
};

describe('useWinterCloud', () => {
  let saveCycle: jest.Mock;
  let markAsCurrent: jest.Mock;
  let clearCurrent: jest.Mock;
  let notify: jest.MockedFunction<WinterNotify>;
  let replaceStoredForecast: jest.Mock;

  beforeEach(() => {
    sessionStorage.clear();
    saveCycle = jest.fn().mockResolvedValue(true);
    markAsCurrent = jest.fn();
    notify = jest.fn() as jest.MockedFunction<WinterNotify>;
    replaceStoredForecast = jest.fn();
    jest.mocked(trackEvent).mockClear();
    clearCurrent = jest.fn();
    jest.mocked(useCloudCycles).mockReturnValue({ saveCycle, markAsCurrent, clearCurrent } as unknown as ReturnType<typeof useCloudCycles>);
    jest.mocked(useEntitlement).mockReturnValue({ premiumActive: true, effectiveSource: 'stripe' } as unknown as ReturnType<typeof useEntitlement>);
  });

  it('saves the Winter envelope through the shared cloud service with its title and stats', async () => {
    const store = buildStore();
    store.dispatch(setWinterTitle('Ice storm'));
    const { result } = renderHook(
      () => useWinterCloud({ userId: USER_ID, enabled: true, replaceStoredForecast, notify }),
      { wrapper: wrapperFor(store) },
    );

    await act(async () => { await result.current.saveToCloud(); });

    const forecast = selectWinterForecast(store.getState());
    expect(saveCycle).toHaveBeenCalledWith(
      'Ice storm',
      getWinterCycleDate(),
      getWinterCloudStats(forecast),
      serializeWinterWorkspace(forecast),
      undefined,
      { workspaceId: 'winter' },
    );
    expect(trackEvent).toHaveBeenCalledWith('winter_cloud_saved');
    expect(notify).toHaveBeenCalledWith('Saved to the cloud', 'success');
    expect(result.current.cloudState.lastCloudSave).not.toBeNull();
  });

  it('refuses a save without premium and sends no cloud request', async () => {
    jest.mocked(useEntitlement).mockReturnValue({ premiumActive: false, effectiveSource: 'none', hasSubscriptionHistory: true } as unknown as ReturnType<typeof useEntitlement>);
    const store = buildStore();
    const { result } = renderHook(
      () => useWinterCloud({ userId: USER_ID, enabled: true, replaceStoredForecast, notify }),
      { wrapper: wrapperFor(store) },
    );

    expect(result.current.cloudState.plan).toBe('lapsed');
    await act(async () => { await result.current.saveToCloud(); });

    expect(saveCycle).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('Cloud save is part of Premium.', 'error');
    expect(trackEvent).not.toHaveBeenCalledWith('winter_cloud_saved');
  });

  it('reports a rejected save and keeps the local forecast message', async () => {
    saveCycle.mockResolvedValue(false);
    const store = buildStore();
    const { result } = renderHook(
      () => useWinterCloud({ userId: USER_ID, enabled: true, replaceStoredForecast, notify }),
      { wrapper: wrapperFor(store) },
    );

    await act(async () => { await result.current.saveToCloud(); });

    expect(notify).toHaveBeenCalledWith('Could not save to the cloud. Your forecast is still saved on this device.', 'error');
    expect(trackEvent).not.toHaveBeenCalledWith('winter_cloud_saved');
    expect(result.current.cloudState.saving).toBe(false);
  });

  it('plans a Clerk-backed account whose subscription ended as lapsed, though the worker reports no source', () => {
    jest.mocked(useEntitlement).mockReturnValue({ premiumActive: false, effectiveSource: 'none', hasSubscriptionHistory: true } as unknown as ReturnType<typeof useEntitlement>);
    const { result } = renderHook(
      () => useWinterCloud({ userId: USER_ID, enabled: true, replaceStoredForecast, notify }),
      { wrapper: wrapperFor(buildStore()) },
    );
    expect(result.current.cloudState.plan).toBe('lapsed');
  });

  it('plans an abandoned checkout, which leaves a Stripe customer but no subscription, as free', () => {
    jest.mocked(useEntitlement).mockReturnValue({ premiumActive: false, effectiveSource: 'none', stripeCustomerId: 'cus_1', hasSubscriptionHistory: false } as unknown as ReturnType<typeof useEntitlement>);
    const { result } = renderHook(
      () => useWinterCloud({ userId: USER_ID, enabled: true, replaceStoredForecast, notify }),
      { wrapper: wrapperFor(buildStore()) },
    );
    expect(result.current.cloudState.plan).toBe('free');
  });

  it('forgets the open cloud copy so a new forecast saves as a new cycle', () => {
    const { result } = renderHook(
      () => useWinterCloud({ userId: USER_ID, enabled: true, replaceStoredForecast, notify }),
      { wrapper: wrapperFor(buildStore()) },
    );
    act(() => result.current.forgetCloudCopy());
    expect(clearCurrent).toHaveBeenCalledTimes(1);
  });

  it('plans free accounts as free rather than lapsed', () => {
    jest.mocked(useEntitlement).mockReturnValue({ premiumActive: false, effectiveSource: 'local' } as unknown as ReturnType<typeof useEntitlement>);
    const { result } = renderHook(
      () => useWinterCloud({ userId: USER_ID, enabled: true, replaceStoredForecast, notify }),
      { wrapper: wrapperFor(buildStore()) },
    );
    expect(result.current.cloudState.plan).toBe('free');
  });

  it('opens a staged Winter cloud copy once, selects it, and clears the handoff', async () => {
    const staged = stageCopy('Freezing rain');
    renderHook(
      () => useWinterCloud({ userId: USER_ID, enabled: true, replaceStoredForecast, notify }),
      { wrapper: wrapperFor(buildStore()) },
    );

    await waitFor(() => expect(replaceStoredForecast).toHaveBeenCalledTimes(1));
    expect(replaceStoredForecast).toHaveBeenCalledWith(expect.objectContaining({ title: staged.title }));
    expect(markAsCurrent).toHaveBeenCalledWith('cycle-1', 'Freezing rain');
    expect(trackEvent).toHaveBeenCalledWith('winter_cloud_opened');
    expect(notify).toHaveBeenCalledWith('Opened "Freezing rain" from the cloud', 'success');
    expect(sessionStorage.getItem(stagedKey(CLOUD_CYCLE_PAYLOAD_KEY))).toBeNull();
    expect(sessionStorage.getItem(stagedKey(CLOUD_CYCLE_META_KEY))).toBeNull();
  });

  it('rejects a staged copy that breaks the Winter schema and clears it', async () => {
    const forecast = { ...createInitialWinterForecast(), title: 'Broken' };
    const broken = { ...serializeWinterWorkspace(forecast), forecast: { ...forecast, amountUnit: 'feet' } };
    sessionStorage.setItem(stagedKey(CLOUD_CYCLE_PAYLOAD_KEY), JSON.stringify(broken));
    sessionStorage.setItem(stagedKey(CLOUD_CYCLE_META_KEY), JSON.stringify({ id: 'cycle-2', label: 'Broken' }));

    renderHook(
      () => useWinterCloud({ userId: USER_ID, enabled: true, replaceStoredForecast, notify }),
      { wrapper: wrapperFor(buildStore()) },
    );

    await waitFor(() => expect(notify).toHaveBeenCalledWith('Could not open that cloud copy. Your save is still stored.', 'error'));
    expect(replaceStoredForecast).not.toHaveBeenCalled();
    expect(markAsCurrent).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(stagedKey(CLOUD_CYCLE_PAYLOAD_KEY))).toBeNull();
  });

  it('does nothing when no Winter handoff is staged', () => {
    renderHook(
      () => useWinterCloud({ userId: USER_ID, enabled: true, replaceStoredForecast, notify }),
      { wrapper: wrapperFor(buildStore()) },
    );
    expect(replaceStoredForecast).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('labels an untitled forecast with the fallback name', () => {
    expect(getWinterCloudLabel({ ...createInitialWinterForecast(), title: '   ' })).toBe('Untitled winter forecast');
  });
});
