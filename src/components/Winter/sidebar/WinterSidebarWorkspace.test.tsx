/**
 * Winter sidebar layout tests. The OpenLayers map is stubbed so these tests
 * cover the local forecast state and UI flows: the empty first-visit state,
 * windows, timeline, layers, custom categories, drawing callbacks with
 * undo/redo, discussion, the Save/JSON and Export dialogs, legend collapsing,
 * the sidebar toggle, and the Winter usage events.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { AppLayoutContext } from '../../Layout/AppLayout';
import { WinterSidebarWorkspace } from './WinterSidebarWorkspace';
import { WINTER_STORAGE_KEY } from '../core/winterPersistence';
import { WINTER_UNOFFICIAL_NOTICE } from '../core/winterExport';
import { trackEvent } from '../../../lib/telemetry/events';
import winterReducer, { selectWinterTimelineEntries, selectWinterWindows } from '../../../store/winterSlice';
import { useWinterCloud } from '../core/useWinterCloud';

const activeCloud = { cloudState: { plan: 'active' as const, lastCloudSave: null, saving: false }, saveToCloud: jest.fn(), forgetCloudCopy: jest.fn() };

jest.mock('../../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('../core/useWinterCloud', () => ({ useWinterCloud: jest.fn() }));

jest.mock('../core/WinterMap', () => ({
  WinterMap: (props: {
    doc: { areas: Array<{ id: string }> };
    onAreaDrawn: (polygon: { type: 'Polygon'; coordinates: number[][][] }) => void;
    onSelectArea: (id: string | null) => void;
    onMapReady?: (map: unknown) => void;
  }) => {
    const React = require('react') as typeof import('react');
    const onMapReady = props.onMapReady;
    React.useEffect(() => {
      onMapReady?.({});
    }, [onMapReady]);
    return (
      <div data-testid="winter-map-stub">
        <button
          type="button"
          onClick={() => props.onAreaDrawn({ type: 'Polygon', coordinates: [[[-96, 42], [-95, 42], [-95, 43], [-96, 43], [-96, 42]]] })}
        >
          Stub draw area
        </button>
        <button type="button" onClick={() => props.onSelectArea(props.doc.areas[0]?.id ?? null)}>Stub select first area</button>
      </div>
    );
  },
}));

jest.mock('../core/mapBox', () => ({
  centerBoxPolygon: jest.fn(() => ({ type: 'Polygon', coordinates: [[[-96, 42], [-95, 42], [-95, 43], [-96, 43], [-96, 42]]] })),
}));

const addToast = jest.fn();

const renderWorkspace = () => {
  const store = configureStore({ reducer: { winter: winterReducer } });
  const view = render(
    <Provider store={store}>
      <AppLayoutContext.Provider value={{ addToast }}>
        <WinterSidebarWorkspace />
      </AppLayoutContext.Provider>
    </Provider>,
  );
  return { ...view, store };
};

const openTab = (name: RegExp | string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};

const windowCard = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name} (Period|Event)`) });

const loadSample = () => fireEvent.click(screen.getByRole('button', { name: 'Load the sample storm' }));

describe('WinterSidebarWorkspace', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    addToast.mockClear();
    jest.mocked(trackEvent).mockClear();
    jest.mocked(useWinterCloud).mockReturnValue(activeCloud);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens empty on a first visit, tracks the sidebar layout, and loads the sample only on request', async () => {
    renderWorkspace();
    expect(screen.getByTestId('winter-workspace')).toBeInTheDocument();
    expect(await screen.findByTestId('winter-map-stub')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Forecast snow and ice your way' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start a forecast' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load the sample storm' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Thursday night/ })).not.toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith('winter_workspace_opened', 'winter');
    expect(trackEvent).toHaveBeenCalledWith('winter_layout_used', 'sidebar');

    loadSample();
    expect(windowCard('Thursday night')).toHaveAttribute('aria-pressed', 'true');
    expect(trackEvent).toHaveBeenCalledWith('winter_sample_loaded', 'winter');

    // The legend is collapsed by default so map polygons stay clear.
    expect(screen.queryByRole('complementary', { name: 'Map legend' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show legend' }));
    const legend = screen.getByRole('complementary', { name: 'Map legend' });
    expect(legend).toHaveTextContent('Snowfall total');
    fireEvent.click(screen.getByRole('button', { name: 'Hide legend' }));
    expect(screen.queryByRole('complementary', { name: 'Map legend' })).not.toBeInTheDocument();
  });

  it('starts a forecast from the empty state, creates a window, and adds a linked timeline entry', () => {
    const { store } = renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Start a forecast' }));
    const windowForm = screen.getByRole('form', { name: 'New time window' });
    fireEvent.change(within(windowForm).getByLabelText('Name'), { target: { value: 'Sunday cleanup' } });
    fireEvent.change(within(windowForm).getByLabelText('Starts'), { target: { value: 'Sun 6:00 AM' } });
    fireEvent.change(within(windowForm).getByLabelText('Ends'), { target: { value: 'Sun 12:00 PM' } });
    fireEvent.click(within(windowForm).getByRole('button', { name: 'Create window' }));
    expect(windowCard('Sunday cleanup')).toHaveAttribute('aria-pressed', 'true');
    expect(trackEvent).toHaveBeenCalledWith('winter_window_created', 'period');
    const sliceWindow = selectWinterWindows(store.getState()).find((window) => window.name === 'Sunday cleanup');
    expect(sliceWindow).toMatchObject({ kind: 'period' });
    expect(Date.parse(sliceWindow?.startsAt ?? '')).toBeLessThan(Date.parse(sliceWindow?.endsAt ?? ''));

    openTab(/^Timeline/);
    fireEvent.click(screen.getByRole('button', { name: /Add entry/ }));
    const timelineForm = screen.getByRole('form', { name: 'New timeline entry' });
    fireEvent.change(within(timelineForm).getByLabelText('When'), { target: { value: 'Sun 7:30 AM' } });
    fireEvent.change(within(timelineForm).getByLabelText('Entry'), { target: { value: 'Roads refreeze' } });
    fireEvent.change(within(timelineForm).getByLabelText(/Linked window/), { target: { value: screen.getByRole('option', { name: 'Sunday cleanup' }).getAttribute('value') } });
    fireEvent.click(within(timelineForm).getByRole('button', { name: 'Add entry' }));
    expect(screen.getByText('Roads refreeze')).toBeInTheDocument();
    expect(screen.getByText('Sun 7:30 AM')).toBeInTheDocument();
    expect(selectWinterTimelineEntries(store.getState())).toContainEqual(expect.objectContaining({
      title: 'Roads refreeze',
      windowId: sliceWindow?.id,
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Sunday cleanup' }));
    expect(screen.getByRole('button', { name: /^Forecast/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('switches windows and shows every window side by side', () => {
    renderWorkspace();
    loadSample();
    fireEvent.click(windowCard('Friday storm'));
    expect(windowCard('Friday storm')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: /Areas in Friday storm \(10\)/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Side by side/ }));
    const compare = screen.getByRole('region', { name: 'Time windows side by side' });
    expect(within(compare).getByText('Thursday night')).toBeInTheDocument();
    expect(within(compare).getByText('Friday storm')).toBeInTheDocument();
    expect(within(compare).getByText('Weekend ice')).toBeInTheDocument();
    expect(within(compare).getAllByRole('button', { name: /Open window|Open this window/ }).length).toBe(3);
    fireEvent.click(within(compare).getAllByRole('button', { name: 'Open window' })[0]);
    expect(screen.queryByRole('region', { name: 'Time windows side by side' })).not.toBeInTheDocument();
  });

  it('adds, hides, reorders, and selects layers', () => {
    renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: /Add layer/ }));
    const layerForm = screen.getByRole('form', { name: 'Add layer' });
    fireEvent.change(within(layerForm).getByLabelText('Layer name'), { target: { value: 'Sleet band' } });
    fireEvent.change(within(layerForm).getByLabelText('Type'), { target: { value: 'ice' } });
    fireEvent.change(within(layerForm).getByLabelText('Mode'), { target: { value: 'probabilistic' } });
    fireEvent.change(within(layerForm).getByLabelText(/Threshold/), { target: { value: '0.1 in' } });
    fireEvent.click(within(layerForm).getByRole('button', { name: 'Add layer' }));
    expect(screen.getAllByText('Sleet band').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Ice · Probabilistic · ≥ 0.1 in/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Hide Sleet band' }));
    expect(screen.getByRole('button', { name: 'Show Sleet band' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Show Sleet band' }));

    fireEvent.click(screen.getByRole('button', { name: 'Move Sleet band down' }));
    fireEvent.click(screen.getByRole('button', { name: /^Ice accumulation/ }));
    expect(screen.getByRole('button', { name: /^Ice accumulation/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Moderate', { selector: '.winter-cat__label' })).toBeInTheDocument();
  });

  it('edits and adds custom categories, and blocks removing a category in use', () => {
    renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Heavy' }));
    const editForm = screen.getByRole('form', { name: 'Edit category' });
    fireEvent.change(within(editForm).getByLabelText('Label'), { target: { value: 'Very heavy' } });
    fireEvent.change(within(editForm).getByLabelText(/Min/), { target: { value: '7' } });
    fireEvent.change(within(editForm).getByLabelText(/Max/), { target: { value: '14' } });
    fireEvent.click(within(editForm).getByRole('button', { name: 'Save changes' }));
    expect(screen.getAllByText('Very heavy').length).toBeGreaterThan(0);
    expect(screen.getAllByText('7-14 in').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Add category/ }));
    const addForm = screen.getByRole('form', { name: 'Add category' });
    fireEvent.change(within(addForm).getByLabelText('Label'), { target: { value: 'Sleet' } });
    fireEvent.change(within(addForm).getByLabelText(/Min/), { target: { value: '0' } });
    fireEvent.change(within(addForm).getByLabelText(/Max/), { target: { value: '0.2' } });
    fireEvent.click(within(addForm).getByRole('button', { name: 'Add category' }));
    expect(screen.getAllByText('Sleet').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sleet' }));
    expect(screen.queryByText('Sleet')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Coating' }));
    expect(addToast).toHaveBeenCalledWith(expect.stringMatching(/used by \d+ areas?/i), 'warning');
    expect(screen.getByText('Coating', { selector: '.winter-cat__label' })).toBeInTheDocument();
  });

  it('allows leaving a category lower bound open', () => {
    renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Heavy' }));
    const form = screen.getByRole('form', { name: 'Edit category' });
    fireEvent.change(within(form).getByLabelText(/Min/), { target: { value: '' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(screen.getAllByText('<12 in').length).toBeGreaterThan(0);
  });

  it('switches amount units across category ranges and the legend', () => {
    renderWorkspace();
    loadSample();
    const units = screen.getByLabelText('Amount units');
    fireEvent.change(units, { target: { value: 'centimeters' } });
    expect(units).toHaveValue('centimeters');
    expect(screen.getAllByText('0-1 cm').length).toBeGreaterThan(0);
    expect(screen.queryByText('0-1 in')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add category/ }));
    expect(screen.getByText(/Ranges are in centimeters/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show legend' }));
    expect(screen.getAllByText('0-1 cm').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Save \/ JSON/ }));
    const dialog = screen.getByRole('dialog', { name: 'Save, JSON & Export' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Load the sample storm' }));
    expect(screen.getByLabelText('Amount units')).toHaveValue('inches');
    expect(screen.getAllByText('0-1 in').length).toBeGreaterThan(0);
  });

  it('edits and deletes a layer while keeping its areas for undo', () => {
    renderWorkspace();
    loadSample();
    expect(screen.getByRole('heading', { name: /Areas in Thursday night \(9\)/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit layer' }));
    const form = screen.getByRole('form', { name: 'Edit layer' });
    expect(within(form).getByLabelText('Layer name')).toHaveValue('Snowfall total');
    fireEvent.change(within(form).getByLabelText('Layer name'), { target: { value: 'Snow totals' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(screen.getAllByText('Snow totals').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Snowfall total/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete layer' }));
    expect(screen.queryByRole('button', { name: /^Snow totals/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Areas in Thursday night \(9\)/ })).toBeInTheDocument();
    expect(addToast).toHaveBeenCalledWith(expect.stringMatching(/Removed layer "Snow totals"/), 'info');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getAllByText('Snow totals').length).toBeGreaterThan(0);
  });

  it('edits probability values on a probabilistic layer', () => {
    renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: /^Snow ≥ 6 in/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit layer' }));
    const form = screen.getByRole('form', { name: 'Edit layer' });
    const probabilities = within(form).getByLabelText(/Probability values/);
    fireEvent.change(probabilities, { target: { value: '10, 50, 90' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit layer' }));
    expect(within(screen.getByRole('form', { name: 'Edit layer' })).getByLabelText(/Probability values/)).toHaveValue('10, 50, 90');
  });

  it('draws via the map callback, adds a center box, selects areas, and undoes/redoes', async () => {
    renderWorkspace();
    loadSample();
    expect(screen.getByRole('heading', { name: /Areas in Thursday night \(9\)/ })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Stub draw area' }));
    expect(screen.getByRole('heading', { name: /Areas in Thursday night \(10\)/ })).toBeInTheDocument();
    expect(screen.getByText('Selected area')).toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith('winter_area_drawn', 'draw');

    fireEvent.click(screen.getByRole('button', { name: 'Add a box in the middle of the view' }));
    expect(trackEvent).toHaveBeenCalledWith('winter_area_drawn', 'box');

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('heading', { name: /Areas in Thursday night \(10\)/ })).toBeInTheDocument();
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
    loadSample();
    openTab('Discuss');
    const editor = screen.getByRole('textbox', { name: 'Forecast discussion' });
    expect(editor.innerHTML).toContain('Thursday night into Friday');
    editor.innerHTML = '<p>Three words here</p>';
    fireEvent.input(editor);
    expect(screen.getByText('3 words')).toBeInTheDocument();
  });

  it('autosaves edits from the Save / JSON dialog, starts blank, and loads the sample back', async () => {
    renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: /Save \/ JSON/ }));
    const dialog = screen.getByRole('dialog', { name: 'Save, JSON & Export' });
    fireEvent.change(within(dialog).getByLabelText('Forecast title'), { target: { value: 'Great Lakes ice storm' } });
    expect(within(dialog).getByText(/Saving locally/)).toBeInTheDocument();
    expect(await within(dialog).findByText(/Autosaved locally/)).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(WINTER_STORAGE_KEY) ?? '{}').title).toBe('Great Lakes ice storm');

    fireEvent.click(within(dialog).getByRole('button', { name: /New blank forecast/ }));
    expect(screen.getByRole('heading', { name: 'Forecast snow and ice your way' })).toBeInTheDocument();
    expect(screen.getByText(/No windows yet/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Start a forecast' }));
    expect(screen.getByRole('form', { name: 'New time window' })).toBeInTheDocument();

    loadSample();
    expect(windowCard('Thursday night')).toBeInTheDocument();
  });

  it('previews the export image with a legend and the unofficial notice, and handles the lapsed cloud state', () => {
    const createObjectURL = jest.fn(() => 'blob:mock');
    const revokeObjectURL = jest.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const exportDialog = screen.getByRole('dialog', { name: 'Export map image' });
    expect(within(exportDialog).getAllByText(WINTER_UNOFFICIAL_NOTICE).length).toBeGreaterThan(0);
    const previewImg = within(exportDialog).getByRole('img', { name: 'Exported winter forecast map' });
    const previewSvg = decodeURIComponent(previewImg.getAttribute('src') ?? '');
    expect(previewImg.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    expect(previewSvg).toContain(WINTER_UNOFFICIAL_NOTICE);
    expect(previewSvg).toContain('Snowfall total');
    expect(previewSvg).toContain('Heavy');
    fireEvent.click(within(exportDialog).getByRole('button', { name: 'Download SVG' }));
    expect(clickSpy).toHaveBeenCalled();
    expect(trackEvent).toHaveBeenCalledWith('winter_exported', 'svg');
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: /Save \/ JSON/ }));
    const saveDialog = screen.getByRole('dialog', { name: 'Save, JSON & Export' });
    fireEvent.click(within(saveDialog).getByRole('button', { name: 'Export JSON' }));
    expect(trackEvent).toHaveBeenCalledWith('winter_exported', 'json');
  });

  it('shows the lapsed cloud state with no save action', () => {
    jest.mocked(useWinterCloud).mockReturnValue({ ...activeCloud, cloudState: { plan: 'lapsed', lastCloudSave: null, saving: false } });
    renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: /Save \/ JSON/ }));
    const saveDialog = screen.getByRole('dialog', { name: 'Save, JSON & Export' });
    expect(within(saveDialog).getByText(/Your Premium cloud save has lapsed/)).toBeInTheDocument();
    expect(within(saveDialog).queryByRole('button', { name: /Save now to cloud/ })).toBeNull();
    expect(within(saveDialog).queryByRole('button', { name: /Delete cloud copy/ })).toBeNull();
  });

  it('collapses and reopens the sidebar so the map can take the full stage', () => {
    renderWorkspace();
    loadSample();
    const rail = screen.getByRole('complementary', { name: 'Winter tools' });
    expect(rail).not.toHaveAttribute('hidden');
    fireEvent.click(screen.getByRole('button', { name: /Hide tools/ }));
    expect(rail).toHaveAttribute('hidden');
    expect(screen.getByRole('button', { name: 'Tools' })).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    expect(rail).not.toHaveAttribute('hidden');
  });
});
