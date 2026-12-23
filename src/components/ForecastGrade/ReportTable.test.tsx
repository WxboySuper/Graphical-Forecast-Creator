/**
 * ReportTable tests. Verify accessible table semantics, column header scope,
 * data-selected row styling, and keyboard/pointer toggle button behavior.
 */
import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { StormReport } from '../../types/stormReports';
import ReportTable from './ReportTable';

const sampleReports: StormReport[] = [
  {
    id: 'tor-1',
    type: 'tornado',
    latitude: 35.2,
    longitude: -97.4,
    time: '21:15Z',
    magnitude: 'EF2',
    location: 'Norman',
    county: 'Cleveland',
    state: 'OK',
  },
  {
    id: 'tor-2',
    type: 'tornado',
    latitude: 35.4,
    longitude: -97.5,
    time: '21:40Z',
    magnitude: 'EF1',
    location: 'Moore',
    county: 'Cleveland',
    state: 'OK',
  },
];

const ControlledReportTable: React.FC<{ onSelectSpy?: jest.Mock }> = ({ onSelectSpy }) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  return (
    <ReportTable
      reports={sampleReports}
      product="tornado"
      selectedId={selectedId}
      open
      onSelect={(report) => {
        onSelectSpy?.(report);
        setSelectedId(report?.id ?? null);
      }}
    />
  );
};

describe('ReportTable', () => {
  it('renders scoped column headers and omits aria-selected and tabIndex from table rows', () => {
    render(<ControlledReportTable />);

    expect(screen.getByRole('table', { name: /tornado storm reports/i })).toBeInTheDocument();

    const headers = screen.getAllByRole('columnheader');
    expect(headers).toHaveLength(4);
    headers.forEach((header) => {
      expect(header).toHaveAttribute('scope', 'col');
    });

    const rows = screen.getAllByRole('row');
    rows.slice(1).forEach((row) => {
      expect(row).not.toHaveAttribute('aria-selected');
      expect(row).not.toHaveAttribute('tabindex');
      expect(row).toHaveAttribute('data-selected', 'false');
    });
  });

  it('toggles selection via Enter and Space on the row button and pointer click on the row', async () => {
    const user = userEvent.setup();
    const onSelectSpy = jest.fn();
    render(<ControlledReportTable onSelectSpy={onSelectSpy} />);

    const firstRowButton = screen.getByRole('button', { name: /tornado, norman, ok/i });
    const rows = screen.getAllByRole('row');
    const firstDataRow = rows[1];

    expect(firstRowButton).toHaveAttribute('aria-pressed', 'false');
    expect(firstDataRow).toHaveAttribute('data-selected', 'false');

    firstRowButton.focus();
    await user.keyboard('{Enter}');
    expect(firstRowButton).toHaveAttribute('aria-pressed', 'true');
    expect(firstDataRow).toHaveAttribute('data-selected', 'true');
    expect(onSelectSpy).toHaveBeenCalledTimes(1);
    expect(onSelectSpy).toHaveBeenLastCalledWith(sampleReports[0]);

    await user.keyboard(' ');
    expect(firstRowButton).toHaveAttribute('aria-pressed', 'false');
    expect(firstDataRow).toHaveAttribute('data-selected', 'false');
    expect(onSelectSpy).toHaveBeenCalledTimes(2);
    expect(onSelectSpy).toHaveBeenLastCalledWith(null);

    await user.click(screen.getByText(/moore, ok/i));
    const secondRowButton = screen.getByRole('button', { name: /tornado, moore, ok/i });
    expect(secondRowButton).toHaveAttribute('aria-pressed', 'true');
    expect(rows[2]).toHaveAttribute('data-selected', 'true');
    expect(onSelectSpy).toHaveBeenCalledTimes(3);
  });

  it('shows a dash in the magnitude cell when the report magnitude is empty', () => {
    const reports: StormReport[] = [{ ...sampleReports[0], id: 'tor-3', magnitude: '' }];
    render(<ReportTable reports={reports} product="tornado" selectedId={null} open onSelect={jest.fn()} />);

    const toggle = screen.getByRole('button', { name: 'tornado, Norman, OK' });
    // eslint-disable-next-line testing-library/no-node-access -- the magnitude cell has no accessible name
    const magnitudeCell = toggle.closest('tr')?.querySelectorAll('td')[2];
    expect(magnitudeCell).toHaveTextContent(/^—$/);
  });
});
