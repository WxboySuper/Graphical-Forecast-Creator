/**
 * Auto-TSTM hook tests. Verify the enabled preview workflow: opening the
 * panel fetches cached guidance for the active day, and a cache miss surfaces
 * as an unavailable error rather than a disabled client switch.
 */
import { act } from '@testing-library/react';
import { AUTO_TSTM_DISABLED } from '../../config/autoTstmDisable';
import {
  cachedResponse,
  mockedRequestLatest,
  openPanelAndWaitForError,
  openPanelAndWaitForPreview,
  renderAutoTstm,
} from '../../testing/autoTstmTestHarness';

describe('useAutoTstm (enabled)', () => {
  beforeEach(() => {
    mockedRequestLatest.mockReset();
  });

  test('client kill switch is off', () => {
    expect(AUTO_TSTM_DISABLED).toBe(false);
  });

  test('does not fetch when the panel is closed', () => {
    renderAutoTstm();
    expect(mockedRequestLatest).not.toHaveBeenCalled();
  });

  test('opening the panel fetches the latest guidance and shows a preview', async () => {
    mockedRequestLatest.mockResolvedValue(cachedResponse);
    const { result } = renderAutoTstm();

    await openPanelAndWaitForPreview(result);

    expect(mockedRequestLatest).toHaveBeenCalledWith(1, 'full', expect.any(AbortSignal));
    expect(result.current.previewResponse).toBe(cachedResponse);
    expect(result.current.errorMessage).toBeNull();
  });

  test('a cache miss surfaces the unavailable message', async () => {
    mockedRequestLatest.mockResolvedValue(null);
    const { result } = renderAutoTstm();

    await openPanelAndWaitForError(result);

    expect(result.current.previewResponse).toBeNull();
    expect(result.current.errorMessage).toMatch(/No cached Auto-TSTM guidance is available/);
  });

  test('fetchPreview hits the network on demand', async () => {
    mockedRequestLatest.mockResolvedValue(cachedResponse);
    const { result } = renderAutoTstm();

    await act(async () => {
      await result.current.fetchPreview();
    });

    expect(mockedRequestLatest).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('preview');
  });
});
