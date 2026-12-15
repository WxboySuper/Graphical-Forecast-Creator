/**
 * Winter workspace tests. The OpenLayers map is mocked out because jsdom has
 * no canvas; the tests cover the workspace behavior around it: switching
 * windows, selecting layers, editing categories, adding timeline entries,
 * and the empty first visit state.
 */
import { MemoryRouter } from 'react-router';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WinterWorkspace } from './WinterWorkspace';
import { trackEvent } from '../../lib/telemetry/events';

jest.mock('../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('../Mesoscale/MesoscaleMap', () => ({
  MesoscaleMap: () => <div data-testid="winter-map-mock" />,
}));

const renderWorkspace = () =>
  render(
    <MemoryRouter>
      <WinterWorkspace />
    </MemoryRouter>,
  );

describe('WinterWorkspace', () => {
  beforeEach(() => {
    jest.mocked(trackEvent).mockClear();
    localStorage.clear();
  });

  it('renders the example storm on the map surface and tracks one open event', () => {
    renderWorkspace();

    expect(screen.getByTestId('winter-workspace')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Map/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByText('Snow totals').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/3 to 6 · 3 in to 6 in/).length).toBeGreaterThan(0);
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('winter_workspace_opened', 'winter');
  });

  it('switches the active window from the Windows tab', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('tab', { name: /Windows/ }));
    await user.click(screen.getByRole('button', { name: /Morning mix and ice/ }));

    expect(screen.getByText('Morning mix and ice', { selector: 'p' })).toBeInTheDocument();
  });

  it('selects a layer and edits its category label and range', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('tab', { name: /Layers/ }));
    const [iceLayerButton] = screen.getAllByRole('button', { name: /Ice accretion/ });
    await user.click(iceLayerButton);

    expect(screen.getByText('Categories for Ice accretion')).toBeInTheDocument();

    const labelInput = screen.getByLabelText('Label for category Moderate');
    fireEvent.change(labelInput, { target: { value: 'Heavy band' } });
    expect(screen.getByLabelText('Label for category Heavy band')).toBeInTheDocument();
    expect(screen.getAllByText(/Heavy band/).length).toBeGreaterThan(0);
  });

  it('adds a timeline entry linked to a window', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('tab', { name: /Timeline/ }));
    fireEvent.change(screen.getByLabelText('When'), { target: { value: 'Sat 21:00' } });
    fireEvent.change(screen.getByLabelText('Entry'), { target: { value: 'Band training east of the lake' } });
    fireEvent.change(screen.getByLabelText('Linked window'), { target: { value: 'w-lake' } });
    await user.click(screen.getByRole('button', { name: 'Add entry' }));

    expect(screen.getByText('Band training east of the lake')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Linked to Lake-effect band' }).length).toBeGreaterThan(0);
  });

  it('shows the first visit state after clearing local data', async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole('tab', { name: /Tools/ }));
    await user.click(screen.getByRole('button', { name: /Clear local data/ }));

    expect(screen.getByRole('heading', { name: 'Start your first winter forecast' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create first window' })).toBeInTheDocument();
  });
});
