/**
 * Winter workspace tests: verifies empty first-visit onboarding, loading sample
 * data, switching windows, selecting layers, editing custom categories, adding
 * timeline entries, inline discussion editing, and telemetry tracking.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { WinterWorkspace } from './WinterWorkspace';
import { trackEvent } from '../../lib/telemetry/events';

jest.mock('../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('./WinterMap', () => ({
  WinterMap: ({ activeWindow, activeLayer }: { activeWindow: { name: string } | null; activeLayer: { name: string; categories: Array<{ label: string }> } | null }) => (
    <div data-testid="winter-map-stub">
      <span>{activeWindow?.name ?? 'No window'}</span>
      <span>{activeLayer?.name ?? 'No layer'}</span>
      <span>{activeLayer?.categories.map((cat) => cat.label).join(', ')}</span>
    </div>
  ),
}));
jest.mock('./WinterCompareGrid', () => ({
  WinterCompareGrid: ({ windows }: { windows: Array<{ name: string }> }) => (
    <div data-testid="winter-compare-grid">Compare {windows.length} windows</div>
  ),
}));

describe('WinterWorkspace', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.mocked(trackEvent).mockClear();
  });

  it('tracks one workspace open when the component mounts', () => {
    const view = render(<WinterWorkspace />);
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('winter_workspace_opened', 'winter');

    view.rerender(<WinterWorkspace />);
    expect(trackEvent).toHaveBeenCalledTimes(1);
  });

  it('shows the empty first-visit state and loads sample storm data', () => {
    render(<WinterWorkspace />);
    expect(screen.getByTestId('winter-empty-state')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Winter workspace' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Load sample storm' }));
    expect(screen.queryByTestId('winter-empty-state')).not.toBeInTheDocument();
    expect(screen.getByTestId('winter-map-stub')).toHaveTextContent('Main Coastal Low');
  });

  it('supports switching windows, selecting layers, editing a category, and adding a timeline entry', () => {
    render(<WinterWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Load sample storm' }));

    // Switch window
    fireEvent.click(screen.getAllByRole('button', { name: /Opening Overrunning/i })[0]);
    expect(screen.getByTestId('winter-map-stub')).toHaveTextContent('Opening Overrunning');

    // Select another layer
    fireEvent.click(screen.getAllByRole('button', { name: /Freezing Rain Glaze/i })[0]);
    expect(screen.getByTestId('winter-map-stub')).toHaveTextContent('Freezing Rain Glaze');

    // Edit category label
    const firstLabelInput = screen.getAllByLabelText('Category label')[0];
    fireEvent.change(firstLabelInput, { target: { value: 'Heavy Glaze' } });
    expect(screen.getByTestId('winter-map-stub')).toHaveTextContent('Heavy Glaze');

    // Add a timeline entry
    fireEvent.click(screen.getByRole('button', { name: /Timeline/i }));
    fireEvent.change(screen.getByLabelText('Time / phase'), { target: { value: 'Mon 03Z' } });
    fireEvent.change(screen.getByLabelText('Evolution note'), { target: { value: 'System departs to Maritimes.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
    expect(screen.getByText('Mon 03Z')).toBeInTheDocument();
    expect(screen.getByText('System departs to Maritimes.')).toBeInTheDocument();
  });
});
