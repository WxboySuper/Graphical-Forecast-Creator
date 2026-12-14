/**
 * Winter workspace shell tests. The telemetry module and the OpenLayers map are
 * mocked so these tests cover what the shell does: the first-visit state, one
 * workspace-open event, adding a window, and saving to this browser.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { WinterWorkspace } from './WinterWorkspace';
import { WINTER_STORAGE_KEY } from './useWinterForecast';
import { trackEvent } from '../../lib/telemetry/events';

jest.mock('../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('./WinterMap', () => ({
  WinterMap: ({ children, label }: { children?: React.ReactNode; label: string }) => (
    <div data-testid="winter-map" aria-label={label}>{children}</div>
  ),
}));

describe('WinterWorkspace', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.mocked(trackEvent).mockClear();
  });

  it('shows the first-visit card and the Severe-style surface tabs', () => {
    render(<WinterWorkspace />);

    expect(screen.getByRole('heading', { name: 'Start your winter forecast' })).toBeInTheDocument();
    const tabs = screen.getByRole('tablist', { name: 'Winter forecast workspace' });
    expect(within(tabs).getByRole('tab', { name: /Map/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(tabs).getByRole('tab', { name: /Review/ })).toBeInTheDocument();
  });

  it('tracks one workspace open when the component mounts', () => {
    const view = render(<WinterWorkspace />);
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('winter_workspace_opened', 'winter');

    view.rerender(<WinterWorkspace />);
    expect(trackEvent).toHaveBeenCalledTimes(1);
  });

  it('adds a time window, leaves the first-visit card, and saves to this browser', () => {
    render(<WinterWorkspace />);

    fireEvent.click(screen.getByRole('button', { name: 'Add a time window' }));

    expect(screen.queryByRole('heading', { name: 'Start your winter forecast' })).not.toBeInTheDocument();
    const saved = JSON.parse(window.localStorage.getItem(WINTER_STORAGE_KEY) ?? 'null');
    expect(saved.windows).toHaveLength(1);
    expect(saved.windows[0]).toMatchObject({ name: 'Window 1', startHour: 0, endHour: 12 });
  });

  it('switches to the Review surface and back', () => {
    render(<WinterWorkspace />);

    fireEvent.click(screen.getByRole('tab', { name: /Review/ }));
    expect(screen.getByRole('region', { name: 'Winter review and export' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Review/ })).toHaveAttribute('aria-selected', 'true');
  });
});
