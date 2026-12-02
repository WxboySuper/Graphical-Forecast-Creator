import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SeasonReportDialog from './SeasonReportDialog';
import type { SeasonReportSummary } from '../../utils/seasonReport';
import { captureContainer, downloadDataUrl } from '../../utils/exportUtils';

jest.mock('../../utils/exportUtils', () => ({
  captureContainer: jest.fn().mockResolvedValue('data:image/png;base64,report'),
  downloadDataUrl: jest.fn(),
}));

const report: SeasonReportSummary = {
  year: 2026,
  throughDate: '2026-12-02',
  forecastCount: 2,
  forecastDays: 3,
  outlookCount: 4,
  hazards: [{ key: 'tornado', label: 'Tornado', count: 2 }],
};

describe('SeasonReportDialog', () => {
  beforeEach(() => jest.clearAllMocks());

  test('exports only after an explicit click and uses a generic filename', async () => {
    render(<SeasonReportDialog summary={report} onClose={jest.fn()} />);
    expect(captureContainer).not.toHaveBeenCalled();
    expect(screen.getByText(/UNOFFICIAL · YOUR SEASON/i)).toBeInTheDocument();
    expect(screen.getByText('Tornado')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Export PNG/i }));

    await waitFor(() => expect(downloadDataUrl).toHaveBeenCalledWith(
      'data:image/png;base64,report',
      'gfc-year-in-forecasting-2026.png',
    ));
    expect(captureContainer).toHaveBeenCalledWith(expect.any(HTMLDivElement), { width: 360, height: 450 });
  });

  test('shows a recoverable message if PNG rendering fails', async () => {
    jest.mocked(captureContainer).mockRejectedValueOnce(new Error('capture unavailable'));
    render(<SeasonReportDialog summary={report} onClose={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Export PNG/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not prepare the PNG/i);
    expect(downloadDataUrl).not.toHaveBeenCalled();
  });
});
