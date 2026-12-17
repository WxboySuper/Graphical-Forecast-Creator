import { renderHook } from '@testing-library/react';
import { useAuth } from '../../../auth/AuthProvider';
import { loadForecastLedger } from '../../../utils/forecastLedger';
import { loadGradeCards } from '../../../utils/verificationV2/gradeHistory';
import { useYearInForecastingData } from './useYearInForecastingData';

jest.mock('../../../auth/AuthProvider', () => ({ useAuth: jest.fn() }));
jest.mock('../../../utils/forecastLedger', () => ({ loadForecastLedger: jest.fn() }));
jest.mock('../../../utils/verificationV2/gradeHistory', () => ({
  accountScope: jest.fn(() => 'user:user-1'),
  loadGradeCards: jest.fn(() => []),
}));

describe('useYearInForecastingData', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (loadForecastLedger as jest.Mock).mockReturnValue([]);
    (loadGradeCards as jest.Mock).mockReturnValue([]);
  });

  test('returns signed-out without reading either account history source', () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'signed_out', user: null });
    const { result } = renderHook(() => useYearInForecastingData(2026));
    expect(result.current).toEqual({ status: 'signed-out', data: null });
    expect(loadForecastLedger).not.toHaveBeenCalled();
    expect(loadGradeCards).not.toHaveBeenCalled();
  });

  test('filters ledger records outside the shared retention window and returns empty state', () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'signed_in', user: { uid: 'user-1' } });
    (loadForecastLedger as jest.Mock).mockReturnValue([{
      date: '2026-02-01', workspaceId: 'severe', savedAt: '2024-01-01T00:00:00.000Z', days: { 1: { outlooks: 1, hazards: {} } },
    }]);
    const { result } = renderHook(() => useYearInForecastingData(2026));
    expect(result.current.status).toBe('empty');
    expect(result.current.data?.forecastCount).toBe(0);
  });
});
