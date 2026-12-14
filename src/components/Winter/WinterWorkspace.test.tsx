/**
 * Winter workspace shell tests. The telemetry module is mocked, so these tests
 * cover what the shell itself does: it names the workspace from the registry,
 * shows the placeholder copy, and records one workspace-open usage event.
 */
import { render, screen } from '@testing-library/react';
import { WinterWorkspace } from './WinterWorkspace';
import { trackEvent } from '../../lib/telemetry/events';

jest.mock('../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));

describe('WinterWorkspace', () => {
  beforeEach(() => {
    jest.mocked(trackEvent).mockClear();
  });

  it('renders the Winter shell from the workspace registry', () => {
    render(<WinterWorkspace />);

    expect(screen.getByRole('heading', { name: 'Winter workspace' })).toBeInTheDocument();
    expect(screen.getByText('Outlooks for snow, ice, and mixed precipitation.')).toBeInTheDocument();
    expect(screen.getByText(/under construction/i)).toBeInTheDocument();
  });

  it('tracks one workspace open when the component mounts', () => {
    const view = render(<WinterWorkspace />);
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('winter_workspace_opened', 'winter');

    view.rerender(<WinterWorkspace />);
    expect(trackEvent).toHaveBeenCalledTimes(1);
  });
});
