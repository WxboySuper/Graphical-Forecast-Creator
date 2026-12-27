jest.mock('../../../metrics/useUserMetrics', () => ({ useUserMetrics: () => ({ metrics: {}, loading: false, error: null }) }));
jest.mock('./useCloudHistory', () => ({ useCloudHistory: () => ({ entries: [], loading: false, failed: false }) }));
import { renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import type { PropsWithChildren } from 'react';
import { useAuth } from '../../../auth/AuthProvider';
import { carryOverAccountHistory } from '../../../utils/accountHistoryCarryOver';
import { getForecastLedgerStorageKey } from '../../../utils/forecastLedger';
import { useYearInForecastingData } from './useYearInForecastingData';

jest.mock('../../../auth/AuthProvider', () => ({ useAuth: jest.fn() }));

/** A simulated migrated account: history saved under the Firebase id, signed in with the Clerk id. */
describe('recap for a migrated account', () => {
  const store = configureStore({ reducer: () => ({ forecast: { savedCycles: [] as unknown[] } }) });
  const wrapper = ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider>;
  const read = () => renderHook(() => useYearInForecastingData(2026), { wrapper }).result.current;

  beforeEach(() => {
    localStorage.clear();
    (useAuth as jest.Mock).mockReturnValue({ status: 'signed_in', user: { uid: 'user_clerk1' } });
    const entries = ['2026-04-17', '2026-06-11', '2026-06-21'].map((date) => ({
      date, workspaceId: 'severe', savedAt: new Date().toISOString(), days: { 1: { outlooks: 1, hazards: {} } },
    }));
    localStorage.setItem(getForecastLedgerStorageKey('firebaseUid1'), JSON.stringify(entries));
  });

  test('has no history before the carry-over', () => {
    expect(read().status).toBe('empty');
  });

  test('shows the old account history after the carry-over', () => {
    carryOverAccountHistory('firebaseUid1', 'user_clerk1');
    expect(read().status).toBe('ready');
    expect(read().data?.forecastCount).toBe(3);
  });
});
