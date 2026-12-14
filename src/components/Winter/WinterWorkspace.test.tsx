/**
 * Winter workspace local session tests.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { WinterWorkspace } from './WinterWorkspace';
import { trackEvent } from '../../lib/telemetry/events';

jest.mock('../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('./WinterMap', () => ({ WinterMap: () => <div aria-label="Winter forecast map" /> }));

describe('WinterWorkspace', () => {
  beforeEach(() => {
    jest.mocked(trackEvent).mockClear();
    localStorage.clear();
  });

  it('starts blank and offers an optional sample forecast', () => {
    render(<WinterWorkspace />);

    expect(screen.getByRole('heading', { name: 'Plan a winter forecast' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Explore a sample' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Start a forecast' })).toHaveLength(2);
  });

  it('creates a sample and autosaves the local session', async () => {
    render(<WinterWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore a sample' }));
    expect(screen.getByDisplayValue('Lake effect setup')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Layers' })).toBeInTheDocument();
    await new Promise(resolve => window.setTimeout(resolve, 400));
    expect(localStorage.getItem('gfc-winter-session-v1')).toContain('Lake effect setup');
  });

  it('tracks one workspace open when the component mounts', () => {
    const view = render(<WinterWorkspace />);
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('winter_workspace_opened', 'winter');

    view.rerender(<WinterWorkspace />);
    expect(trackEvent).toHaveBeenCalledTimes(1);
  });
});
