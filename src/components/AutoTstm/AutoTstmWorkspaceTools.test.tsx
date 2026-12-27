/**
 * Checks how the forecast toolbar reports that Auto-TSTM is switched off on a deployment.
 */
import { fireEvent, render, screen } from '@testing-library/react';

import { AutoTstmWorkspaceTools } from './AutoTstmWorkspaceTools';
import type { UseAutoTstmResult } from '../../hooks/useAutoTstm';

jest.mock('../../config/serverCapabilityStatus', () => ({
  useServerBackedFeatureRuntimeState: () => 'unavailable',
  useServerCapabilityAvailable: () => false,
}));

test('shows a small status with its explanation on tap instead of a message box', async () => {
  render(<AutoTstmWorkspaceTools autoTstm={{ isDaySupported: true, isPanelOpen: false } as UseAutoTstmResult} />);

  fireEvent.click(screen.getByRole('button', { name: 'Auto-TSTM off' }));

  expect(screen.getByText(/isn't available on this version of GFC/)).toBeInTheDocument();
});
