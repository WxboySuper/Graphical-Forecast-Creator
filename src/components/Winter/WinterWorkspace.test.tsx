/**
 * Winter workspace tests. The OpenLayers map is stubbed so these tests cover
 * the local forecast state and UI flows: windows, timeline, layers, custom
 * categories, drawing callbacks with undo/redo, discussion, file/cloud, and
 * the empty first-visit state.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { AppLayoutContext } from '../Layout/AppLayout';
import { WinterWorkspace } from './WinterWorkspace';
import { WINTER_STORAGE_KEY } from './winterModel';
import { trackEvent } from '../../lib/telemetry/events';

jest.mock('../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));

jest.mock('./WinterMap', () => ({
  WinterMap: (props: {
    doc: { areas: Array<{ id: string }> };
    onAreaDrawn: (polygon: { type: 'Polygon'; coordinates: number[][][] }) => void;
    onSelectArea: (id: string | null) => void;
  }) => (
    <div data-testid="winter-map-stub">
      <button
        type="button"
        onClick={() => props.onAreaDrawn({ type: 'Polygon', coordinates: [[[-96, 42], [-95, 42], [-95, 43], [-96, 43], [-96, 42]]] })}
      >
        Stub draw area
      </button>
      <button type="button" onClick={() => props.onSelectArea(props.doc.areas[0]?.id ?? null)}>Stub select first area</button>
    </div>
  ),
  centerBoxPolygon: jest.fn(() => ({ type: 'Polygon', coordinates: [[[-96, 42], [-95, 42], [-95, 43], [-96, 43], [-96, 42]]] })),
}));

const addToast = jest.fn();

const renderWorkspace = () => render(
  <AppLayoutContext.Provider value={{ addToast }}>
    <WinterWorkspace />
  </AppLayoutContext.Provider>,
);

const openTab = (name: RegExp | string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};

const windowCard = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name} (Period|Event)`) });

describe('WinterWorkspace', () => {
  beforeEach(() => {
    window.localStorage.clear();
    addToast.mockClear();
    jest.mocked(trackEvent).mockClear();
  });

  it('renders the sample forecast and tracks one workspace open', () => {
    const view = renderWorkspace();
    expect(screen.getByTestId('winter-workspace')).toBeInTheDocument();
    expect(screen.getByTestId('winter-map-stub')).toBeInTheDocument();
    expect(windowCard('Thursday night')).toHaveAttribute('aria-pressed', 'true');
    expect(windowCard('Friday storm')).toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('winter_workspace_opened', 'winter');
    view.rerender(
      <AppLayoutContext.Provider value={{ addToast }}>
        <WinterWorkspace />
      </AppLayoutContext.Provider>,
    );
    expect(trackEvent).toHaveBeenCalledTimes(1);
  });

  it('switches windows and shows every window side by side', () => {
    renderWorkspace();
    fireEvent.click(windowCard('Friday storm'));
    expect(windowCard('Friday storm')).toHaveAttribute('aria-pressed', 'true');
    openTab('Areas (10)');
    expect(screen.getByRole('heading', { name: /Areas in Friday storm \(10\)/ })).toBeInTheDocument();

    openTab('Windows');
    fireEvent.click(screen.getByRole('button', { name: /Side by side/ }));
    const compare = screen.getByRole('region', { name: 'Time windows side by side' });
    expect(within(compare).getByText('Thursday night')).toBeInTheDocument();
    expect(within(compare).getByText('Friday storm')).toBeInTheDocument();
    expect(within(compare).getByText('Weekend ice')).toBeInTheDocument();
    expect(within(compare).getAllByRole('button', { name: /Open window|Open this window/ }).length).toBe(3);
    fireEvent.click(within(compare).getAllByRole('button', { name: 'Open window' })[0]);
    expect(screen.queryByRole('region', { name: 'Time windows side by side' })).not.toBeInTheDocument();
  });

  it('creates a named window and a timeline entry linked to a window', () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: /New window/ }));
    const windowForm = screen.getByRole('form', { name: 'New time window' });
    fireEvent.change(within(windowForm).getByLabelText('Name'), { target: { value: 'Sunday cleanup' } });
    fireEvent.change(within(windowForm).getByLabelText('Starts'), { target: { value: 'Sun 6:00 AM' } });
    fireEvent.change(within(windowForm).getByLabelText('Ends'), { target: { value: 'Sun 12:00 PM' } });
    fireEvent.click(within(windowForm).getByRole('button', { name: 'Create window' }));
    expect(windowCard('Sunday cleanup')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: /Add entry/ }));
    const timelineForm = screen.getByRole('form', { name: 'New timeline entry' });
    fireEvent.change(within(timelineForm).getByLabelText('When'), { target: { value: 'Sun 7:30 AM' } });
    fireEvent.change(within(timelineForm).getByLabelText('Entry'), { target: { value: 'Roads refreeze' } });
    fireEvent.change(within(timelineForm).getByLabelText(/Linked window/), { target: { value: screen.getByRole('option', { name: 'Friday storm' }).getAttribute('value') } });
    fireEvent.click(within(timelineForm).getByRole('button', { name: 'Add entry' }));
    expect(screen.getByText('Roads refreeze')).toBeInTheDocument();
    expect(screen.getByText('Sun 7:30 AM')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Friday storm' }).length).toBeGreaterThan(0);
  });

  it('adds, hides, reorders, and selects layers', () => {
    renderWorkspace();
    openTab('Layers');
    // Add a new layer; it becomes the selected top layer.
    fireEvent.click(screen.getByRole('button', { name: /Add layer/ }));
    const layerForm = screen.getByRole('form', { name: 'Add layer' });
    fireEvent.change(within(layerForm).getByLabelText('Layer name'), { target: { value: 'Sleet band' } });
    fireEvent.change(within(layerForm).getByLabelText('Type'), { target: { value: 'ice' } });
    fireEvent.change(within(layerForm).getByLabelText('Mode'), { target: { value: 'probabilistic' } });
    fireEvent.change(within(layerForm).getByLabelText(/Threshold/), { target: { value: '0.1 in' } });
    fireEvent.click(within(layerForm).getByRole('button', { name: 'Add layer' }));
    expect(screen.getAllByText('Sleet band').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Ice · Probabilistic · ≥ 0.1 in/).length).toBeGreaterThan(0);

    // Hide and show the new layer.
    fireEvent.click(screen.getByRole('button', { name: 'Hide Sleet band' }));
    expect(screen.getByRole('button', { name: 'Show Sleet band' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Show Sleet band' }));

    // Move it down and select the existing ice layer.
    fireEvent.click(screen.getByRole('button', { name: 'Move Sleet band down' }));
    fireEvent.click(screen.getByRole('button', { name: /^Ice accumulation/ }));
    expect(screen.getByRole('button', { name: /^Ice accumulation/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Moderate', { selector: '.winter-cat__label' })).toBeInTheDocument();
  });

  it('edits and adds custom categories, and blocks removing a category in use', () => {
    renderWorkspace();
    openTab('Layers');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Heavy' }));
    const editForm = screen.getByRole('form', { name: 'Edit category' });
    fireEvent.change(within(editForm).getByLabelText('Label'), { target: { value: 'Very heavy' } });
    fireEvent.change(within(editForm).getByLabelText(/Min/), { target: { value: '7' } });
    fireEvent.change(within(editForm).getByLabelText(/Max/), { target: { value: '14' } });
    fireEvent.click(within(editForm).getByRole('button', { name: 'Save changes' }));
    expect(screen.getAllByText('Very heavy').length).toBeGreaterThan(0);
    expect(screen.getAllByText('7-14 in').length).toBeGreaterThan(0);

    // Add an unused category, then remove it.
    fireEvent.click(screen.getByRole('button', { name: /Add category/ }));
    const addForm = screen.getByRole('form', { name: 'Add category' });
    fireEvent.change(within(addForm).getByLabelText('Label'), { target: { value: 'Sleet' } });
    fireEvent.change(within(addForm).getByLabelText(/Min/), { target: { value: '0' } });
    fireEvent.change(within(addForm).getByLabelText(/Max/), { target: { value: '0.2' } });
    fireEvent.click(within(addForm).getByRole('button', { name: 'Add category' }));
    expect(screen.getAllByText('Sleet').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sleet' }));
    expect(screen.queryByText('Sleet')).not.toBeInTheDocument();

    // A category that is used by an area cannot be removed silently.
    fireEvent.click(screen.getByRole('button', { name: 'Remove Coating' }));
    expect(addToast).toHaveBeenCalledWith(expect.stringMatching(/used by \d+ areas?/i), 'warning');
    expect(screen.getByText('Coating', { selector: '.winter-cat__label' })).toBeInTheDocument();
  });

  it('draws via the map callback, selects areas, and undoes/redoes', () => {
    renderWorkspace();
    openTab('Areas (9)');
    fireEvent.click(screen.getByRole('button', { name: 'Stub draw area' }));
    expect(screen.getByRole('heading', { name: /Areas in Thursday night \(10\)/ })).toBeInTheDocument();
    expect(screen.getByText('Selected area')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('heading', { name: /Areas in Thursday night \(9\)/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getByRole('heading', { name: /Areas in Thursday night \(10\)/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Stub select first area' }));
    expect(screen.getByRole('button', { name: 'Delete area' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete area' }));
    expect(screen.getByRole('heading', { name: /Areas in Thursday night \(9\)/ })).toBeInTheDocument();
  });

  it('writes inline discussion and updates the word count', () => {
    renderWorkspace();
    openTab('Discussion');
    const editor = screen.getByRole('textbox', { name: 'Forecast discussion' });
    expect(editor.innerHTML).toContain('Thursday night into Friday');
    editor.innerHTML = '<p>Three words here</p>';
    fireEvent.input(editor);
    expect(screen.getByText('3 words')).toBeInTheDocument();
  });

  it('autosaves local edits, shows the empty first-visit state, and loads the example back', async () => {
    renderWorkspace();
    openTab('File');
    expect(screen.getByText(/Autosaved locally/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Forecast title'), { target: { value: 'Great Lakes ice storm' } });
    expect(screen.getByText(/Saving locally/)).toBeInTheDocument();
    expect(await screen.findByText(/Autosaved locally/)).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(WINTER_STORAGE_KEY) ?? '{}').title).toBe('Great Lakes ice storm');

    fireEvent.click(screen.getByRole('button', { name: /New blank forecast/ }));
    expect(screen.getByRole('heading', { name: 'Forecast snow and ice your way' })).toBeInTheDocument();
    expect(screen.getByText(/No windows yet/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create your first window' }));
    expect(screen.getByRole('form', { name: 'New time window' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Load example forecast/ }));
    expect(windowCard('Thursday night')).toBeInTheDocument();
  });

  it('previews the export image with a legend from the categories and handles the lapsed cloud state', () => {
    renderWorkspace();
    openTab('File');
    fireEvent.click(screen.getByRole('button', { name: /Preview and export image/ }));
    const exportDialog = screen.getByRole('dialog', { name: 'Export map image' });
    const previewSvg = within(exportDialog).getByRole('img', { name: 'Exported winter forecast map' });
    expect(previewSvg).toHaveTextContent('Snowfall total');
    expect(previewSvg).toHaveTextContent('Heavy');
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: /Manage cloud save/ }));
    const cloudDialog = screen.getByRole('dialog', { name: /Cloud save/ });
    expect(within(cloudDialog).getByText(/Premium cloud save is on/)).toBeInTheDocument();
    fireEvent.click(within(cloudDialog).getByRole('button', { name: 'Lapsed account' }));
    expect(within(cloudDialog).getByText(/Your Premium cloud save has lapsed/)).toBeInTheDocument();
    fireEvent.click(within(cloudDialog).getByRole('button', { name: /Delete cloud copy/ }));
    fireEvent.click(within(cloudDialog).getByRole('button', { name: 'Delete permanently' }));
    expect(addToast).toHaveBeenCalledWith('Cloud copy deleted. Your local forecast is untouched.', 'info');
  });
});
