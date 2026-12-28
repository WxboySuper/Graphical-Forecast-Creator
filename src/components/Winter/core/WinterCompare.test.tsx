/**
 * WinterCompare tests. Verify side-by-side window selection buttons expose
 * programmatic `aria-pressed` state without conflicting `aria-current`.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WinterCompare } from './WinterCompare';
import type { WinterForecastDoc } from './winterTypes';

const createDoc = (activeWindowId: string): WinterForecastDoc => ({
  version: 1,
  title: 'Winter storm',
  amountUnit: 'inches',
  activeWindowId,
  activeLayerId: null,
  windows: [
    {
      id: 'win-1',
      name: 'Overnight band',
      type: 'period',
      starts: 'Fri 00Z',
      ends: 'Fri 12Z',
    },
    {
      id: 'win-2',
      name: 'Morning commute',
      type: 'event',
      starts: 'Fri 15Z',
      ends: '',
    },
  ],
  layers: [],
  areas: [],
  timeline: [],
  discussion: '',
});

describe('WinterCompare', () => {
  it('exposes aria-pressed on window selection buttons matching the active window', async () => {
    const user = userEvent.setup();
    const onOpenWindow = jest.fn();
    const { rerender } = render(
      <WinterCompare doc={createDoc('win-1')} onOpenWindow={onOpenWindow} onExit={jest.fn()} />
    );

    const activeButton = screen.getByRole('button', { name: 'Open this window' });
    const inactiveButton = screen.getByRole('button', { name: 'Open window' });

    expect(activeButton).toHaveAttribute('aria-pressed', 'true');
    expect(activeButton).not.toHaveAttribute('aria-current');
    expect(inactiveButton).toHaveAttribute('aria-pressed', 'false');
    expect(inactiveButton).not.toHaveAttribute('aria-current');

    await user.click(inactiveButton);
    expect(onOpenWindow).toHaveBeenCalledWith('win-2');

    rerender(<WinterCompare doc={createDoc('win-2')} onOpenWindow={onOpenWindow} onExit={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Open this window' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Open window' })).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('WinterCompare empty state', () => {
  it('names no Windows tab, because the sidebar layout has none', () => {
    const emptyDoc = { ...createDoc('win-1'), windows: [], activeWindowId: null } as WinterForecastDoc;
    render(<WinterCompare doc={emptyDoc} onOpenWindow={jest.fn()} onExit={jest.fn()} />);
    expect(screen.getByText('No time windows yet. Create windows first, then compare them here.')).toBeInTheDocument();
    expect(screen.queryByText(/Windows tab/)).not.toBeInTheDocument();
  });
});
