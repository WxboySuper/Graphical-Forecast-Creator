/**
 * Winter sidebar layout tests. The OpenLayers map is stubbed so these tests
 * cover the local forecast state and UI flows: the empty first-visit state,
 * windows, timeline, layers, custom categories, drawing callbacks with
 * undo/redo, discussion, the Save/JSON and Export dialogs, legend collapsing,
 * the sidebar toggle, and the Winter usage events.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { AppLayoutContext } from '../../Layout/AppLayout';
import { WinterSidebarWorkspace } from './WinterSidebarWorkspace';
import { WINTER_STORAGE_KEY } from '../core/winterPersistence';
import { trackEvent } from '../../../lib/telemetry/events';
import { downloadDataUrl, exportMapAsImage, getFormattedDate } from '../../../utils/exportUtils';
import winterReducer, { selectWinterTimelineEntries, selectWinterWindows } from '../../../store/winterSlice';
import { useWinterCloud } from '../core/useWinterCloud';

const activeCloud = { cloudState: { plan: 'active' as const, lastCloudSave: null, saving: false }, saveToCloud: jest.fn(), forgetCloudCopy: jest.fn() };

jest.mock('../../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('../../../utils/exportUtils', () => ({
  exportMapAsImage: jest.fn(),
  downloadDataUrl: jest.fn(),
  getFormattedDate: jest.fn(() => '2026-04-22 15:49'),
}));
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
      onMapReady?.({ getInteractions: () => ({ getArray: () => [], on: () => undefined, un: () => undefined }) });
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
        <button type="button" onClick={() => onMapReady?.({ getInteractions: () => ({ getArray: () => [], on: () => undefined, un: () => undefined }) })}>Ready map</button>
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

const loadSample = () => {
  fireEvent.click(screen.getByRole('button', { name: /Save \/ JSON/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Load the sample storm' }));
};

describe('WinterSidebarWorkspace', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    addToast.mockClear();
    jest.mocked(trackEvent).mockClear();
    jest.mocked(exportMapAsImage).mockReset();
    jest.mocked(downloadDataUrl).mockClear();
    jest.mocked(getFormattedDate).mockReturnValue('2026-04-22 15:49');
    jest.mocked(useWinterCloud).mockReturnValue(activeCloud);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens empty on a first visit, tracks the sidebar layout, and loads the sample only on request', async () => {
    renderWorkspace();
    expect(screen.getByTestId('winter-workspace')).toBeInTheDocument();
    expect(await screen.findByTestId('winter-map-stub')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Forecast snow and ice your way' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load the sample storm' })).not.toBeInTheDocument();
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

  it('points the sidebar notices at Forecast tab sections, never at a Windows or Layers tab', () => {
    const { store } = renderWorkspace();
    expect(screen.getByText("Create a time window in the Forecast tab's Time windows section to draw areas.")).toBeInTheDocument();
    expect(screen.getByText("No active time window. Pick or create one in the Forecast tab's Time windows section.")).toBeInTheDocument();
    expect(screen.queryByText(/Windows tab/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'New window' }));
    const windowForm = screen.getByRole('form', { name: 'New time window' });
    fireEvent.change(within(windowForm).getByLabelText('Name'), { target: { value: 'Sunday cleanup' } });
    fireEvent.change(within(windowForm).getByLabelText('Starts'), { target: { value: 'Sun 6:00 AM' } });
    fireEvent.change(within(windowForm).getByLabelText('Ends'), { target: { value: 'Sun 12:00 PM' } });
    fireEvent.click(within(windowForm).getByRole('button', { name: 'Create window' }));
    expect(selectWinterWindows(store.getState()).map((window) => window.name)).toContain('Sunday cleanup');
    expect(screen.getByText("Add a layer in the Forecast tab's Layers section before drawing.")).toBeInTheDocument();
    expect(screen.queryByText(/Layers tab/)).not.toBeInTheDocument();
  });

  it('starts a forecast from the Windows panel, creates a window, and adds a linked timeline entry', () => {
    const { store } = renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'New window' }));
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
    expect(screen.getAllByText('0-2.54 cm').length).toBeGreaterThan(0);
    expect(screen.getAllByText('15.24-30.48 cm').length).toBeGreaterThan(0);
    expect(screen.queryByText('0-1 in')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add category/ }));
    expect(screen.getByText(/Ranges are in centimeters/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show legend' }));
    expect(screen.getAllByText('0-2.54 cm').length).toBeGreaterThan(0);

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

  it('rejects a layer name already used in the forecast on add and on rename', () => {
    renderWorkspace();
    loadSample();
    const layerNames = () => screen.queryAllByText('Snowfall total', { selector: '.winter-layer__name' }).length;
    expect(layerNames()).toBe(1);

    // Add with the same name, differing only in case and spacing: rejected, form stays open.
    fireEvent.click(screen.getByRole('button', { name: /Add layer/ }));
    let form = screen.getByRole('form', { name: 'Add layer' });
    fireEvent.change(within(form).getByLabelText('Layer name'), { target: { value: '  snowfall TOTAL ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add layer' }));
    expect(screen.getByRole('alert')).toHaveTextContent('A layer named "snowfall TOTAL" already exists. Choose a different name.');
    form = screen.getByRole('form', { name: 'Add layer' });
    expect(layerNames()).toBe(1);

    // A unique name saves and clears the duplicate notice.
    fireEvent.change(within(form).getByLabelText('Layer name'), { target: { value: 'Snow B' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add layer' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getAllByText('Snow B', { selector: '.winter-layer__name' }).length).toBe(1);

    // Renaming onto an existing name is rejected and the saved name is unchanged.
    fireEvent.click(screen.getByRole('button', { name: 'Edit layer' }));
    form = screen.getByRole('form', { name: 'Edit layer' });
    fireEvent.change(within(form).getByLabelText('Layer name'), { target: { value: 'Snowfall   total' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(screen.getByRole('alert')).toHaveTextContent('A layer named "Snowfall total" already exists.');
    expect(screen.getByRole('form', { name: 'Edit layer' })).toBeInTheDocument();
    expect(layerNames()).toBe(1);
    expect(screen.getAllByText('Snow B', { selector: '.winter-layer__name' }).length).toBe(1);
  });

  it('numbers the default name of unnamed layers instead of refusing them', () => {
    renderWorkspace();
    loadSample();
    for (let i = 0; i < 2; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: /Add layer/ }));
      const form = screen.getByRole('form', { name: 'Add layer' });
      fireEvent.click(within(form).getByRole('button', { name: 'Add layer' }));
    }
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getAllByText('Snow layer 2', { selector: '.winter-layer__name' }).length).toBe(1);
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
    expect(screen.getByText(/No windows yet/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'New window' }));
    expect(screen.getByRole('form', { name: 'New time window' })).toBeInTheDocument();

    loadSample();
    expect(windowCard('Thursday night')).toBeInTheDocument();
  });

  it('exports a map image through the shared modal with the expanded legend and unofficial badge', async () => {
    jest.mocked(exportMapAsImage).mockResolvedValue('data:image/jpeg;base64,winter');
    renderWorkspace();
    loadSample();
    await screen.findByTestId('winter-map-stub');
    fireEvent.click(screen.getByRole('button', { name: 'Ready map' }));
    expect(screen.queryByRole('complementary', { name: 'Map legend' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const exportDialog = screen.getByRole('dialog', { name: 'Export Forecast Image' });
    const exportRoot = screen.getByTestId('winter-map-export-root');
    const legend = within(exportRoot).getByRole('complementary', { name: 'Map legend', hidden: true });
    expect(legend).toHaveTextContent('Snowfall total');
    expect(legend).toHaveTextContent('Heavy');
    expect(within(exportRoot).getByRole('button', { name: 'Hide legend', hidden: true })).toHaveAttribute('aria-expanded', 'true');
    expect(within(exportRoot).getByLabelText('This is an unofficial forecast for educational purposes only')).toBeInTheDocument();

    fireEvent.change(within(exportDialog).getByLabelText('Image Title (optional)'), { target: { value: 'Great Lakes snow' } });
    fireEvent.click(within(exportDialog).getByRole('button', { name: 'Export' }));

    await waitFor(() => expect(exportMapAsImage).toHaveBeenCalledTimes(1));
    expect(exportMapAsImage).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        title: 'Great Lakes snow',
        format: 'jpeg',
        quality: 0.92,
        includeLegendAndStatus: true,
        legendSelector: '.winter-legend__panel',
        exportRootSelector: '.winter-map-export-root',
        hiddenSelectors: ['.winter-legend__toggle'],
      }),
    );
    expect(downloadDataUrl).toHaveBeenCalledWith(
      'data:image/jpeg;base64,winter',
      'winter-forecast-map-2026-04-22 15:49.jpg',
    );
    expect(trackEvent).toHaveBeenCalledWith('forecast_exported', 'jpeg');
    expect(trackEvent).toHaveBeenCalledWith('winter_exported', 'jpeg');
    expect(addToast).toHaveBeenCalledWith('Export ready. Your download has started.', 'info');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Export Forecast Image' })).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Map legend' })).not.toBeInTheDocument());
    expect(within(screen.getByTestId('winter-map-export-root')).getByRole('button', { name: 'Show legend' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('cancels the shared export modal without exporting and keeps JSON export working', () => {
    const createObjectURL = jest.fn(() => 'blob:mock');
    const revokeObjectURL = jest.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const exportDialog = screen.getByRole('dialog', { name: 'Export Forecast Image' });
    fireEvent.click(within(exportDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Export Forecast Image' })).not.toBeInTheDocument();
    expect(exportMapAsImage).not.toHaveBeenCalled();
    expect(screen.queryByRole('complementary', { name: 'Map legend' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Save \/ JSON/ }));
    const saveDialog = screen.getByRole('dialog', { name: 'Save, JSON & Export' });
    fireEvent.click(within(saveDialog).getByRole('button', { name: 'Export JSON' }));
    expect(clickSpy).toHaveBeenCalled();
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

  it('blocks a time window whose end is before its start, with a message', () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'New window' }));
    const form = screen.getByRole('form', { name: 'New time window' });
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Reversed' } });
    fireEvent.change(within(form).getByLabelText('Starts'), { target: { value: 'Fri 1:00 PM' } });
    fireEvent.change(within(form).getByLabelText('Ends'), { target: { value: 'Fri 7:00 AM' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Create window' }));
    expect(screen.getByRole('alert')).toHaveTextContent('ends before it starts');
    expect(screen.getByRole('form', { name: 'New time window' })).toBeInTheDocument();
    expect(addToast).not.toHaveBeenCalledWith(expect.stringMatching(/Created window "Reversed"/), expect.anything());
    expect(screen.queryByText(/Fri 1:00 PM - Fri 7:00 AM/)).not.toBeInTheDocument();
  });

  it('clears the reversed-window message once the times are corrected', () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'New window' }));
    const form = screen.getByRole('form', { name: 'New time window' });
    fireEvent.change(within(form).getByLabelText('Starts'), { target: { value: 'Fri 1:00 PM' } });
    fireEvent.change(within(form).getByLabelText('Ends'), { target: { value: 'Fri 7:00 AM' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Create window' }));
    expect(screen.getByRole('alert')).toHaveTextContent('ends before it starts');
    fireEvent.change(within(form).getByLabelText('Ends'), { target: { value: 'Sun 7:00 AM' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps physical amounts when the unit is toggled repeatedly', () => {
    renderWorkspace();
    loadSample();
    const units = screen.getByLabelText('Amount units');
    for (let i = 0; i < 25; i += 1) {
      fireEvent.change(units, { target: { value: 'centimeters' } });
      fireEvent.change(units, { target: { value: 'inches' } });
    }
    expect(units).toHaveValue('inches');
    expect(screen.getAllByText('6-12 in').length).toBeGreaterThan(0);
    expect(screen.getAllByText('0-1 in').length).toBeGreaterThan(0);
  });

  it('undoes a unit change and restores the old unit with the old values', () => {
    renderWorkspace();
    loadSample();
    const units = screen.getByLabelText('Amount units');
    fireEvent.change(units, { target: { value: 'centimeters' } });
    expect(screen.getAllByText('15.24-30.48 cm').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByLabelText('Amount units')).toHaveValue('inches');
    expect(screen.getAllByText('6-12 in').length).toBeGreaterThan(0);
  });

  it('closes an open category edit when the unit changes so stale values cannot be saved', () => {
    renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Heavy' }));
    expect(screen.getByRole('form', { name: 'Edit category' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Amount units'), { target: { value: 'centimeters' } });
    expect(screen.queryByRole('form', { name: 'Edit category' })).not.toBeInTheDocument();
    expect(screen.getAllByText('15.24-30.48 cm').length).toBeGreaterThan(0);
  });

  describe('probability category ranges', () => {
    const addProbabilityCategory = (label: string, min: string, max: string) => {
      fireEvent.click(screen.getByRole('button', { name: /^Snow ≥ 6 in/ }));
      fireEvent.click(screen.getByRole('button', { name: /Add category/ }));
      const form = screen.getByRole('form', { name: 'Add category' });
      fireEvent.change(within(form).getByLabelText('Label'), { target: { value: label } });
      fireEvent.change(within(form).getByLabelText(/Min/), { target: { value: min } });
      fireEvent.change(within(form).getByLabelText(/Max/), { target: { value: max } });
      fireEvent.click(within(form).getByRole('button', { name: 'Add category' }));
    };

    it('blocks a probability bound outside 0-100 with a message', () => {
      renderWorkspace();
      loadSample();
      addProbabilityCategory('Overflow', '150', '-20');
      expect(screen.getByRole('alert')).toHaveTextContent('between 0 and 100');
      expect(screen.getByRole('form', { name: 'Add category' })).toBeInTheDocument();
      expect(screen.queryByText('Overflow')).not.toBeInTheDocument();
    });

    it('blocks a minimum above the maximum with a message', () => {
      renderWorkspace();
      loadSample();
      addProbabilityCategory('Inverted', '80', '20');
      expect(screen.getByRole('alert')).toHaveTextContent('Min cannot be above Max');
      expect(screen.queryByText('Inverted')).not.toBeInTheDocument();
    });

    it('blocks a minimum below 0 while the maximum is valid', () => {
      renderWorkspace();
      loadSample();
      addProbabilityCategory('LowMin', '-5', '50');
      expect(screen.getByRole('alert')).toHaveTextContent('between 0 and 100');
      expect(screen.queryByText('LowMin')).not.toBeInTheDocument();
    });

    it('blocks a maximum above 100 while the minimum is valid', () => {
      renderWorkspace();
      loadSample();
      addProbabilityCategory('HighMax', '10', '120');
      expect(screen.getByRole('alert')).toHaveTextContent('between 0 and 100');
      expect(screen.queryByText('HighMax')).not.toBeInTheDocument();
    });

    it('blocks an inverted categorical range while editing and keeps the form open', () => {
      renderWorkspace();
      loadSample();
      fireEvent.click(screen.getByRole('button', { name: 'Edit Heavy' }));
      const editForm = screen.getByRole('form', { name: 'Edit category' });
      fireEvent.change(within(editForm).getByLabelText(/Min/), { target: { value: '20' } });
      fireEvent.change(within(editForm).getByLabelText(/Max/), { target: { value: '10' } });
      fireEvent.click(within(editForm).getByRole('button', { name: 'Save changes' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Min cannot be above Max');
      expect(screen.getByRole('form', { name: 'Edit category' })).toBeInTheDocument();
      expect(screen.getAllByText('6-12 in').length).toBeGreaterThan(0);
    });

    it('still saves a valid probability range', () => {
      renderWorkspace();
      loadSample();
      addProbabilityCategory('Likely', '20', '80');
      expect(screen.getAllByText('Likely').length).toBeGreaterThan(0);
    });
  });

  it('shortens a long window name in the success toast without changing the window', () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'New window' }));
    const form = screen.getByRole('form', { name: 'New time window' });
    const longName = `Snow band ${'x'.repeat(190)}`;
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: longName } });
    fireEvent.click(within(form).getByRole('button', { name: 'Create window' }));
    const toast = addToast.mock.calls.map(([message]) => String(message)).find((message) => message.startsWith('Created window'));
    expect(toast).toBeDefined();
    expect(toast!.length).toBeLessThanOrEqual(80);
    expect(toast).toContain('…');
  });

  it('shortens a long category label in the add success toast', () => {
    renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: /Add category/ }));
    const addForm = screen.getByRole('form', { name: 'Add category' });
    const longLabel = `Heavy ${'x'.repeat(190)}`;
    fireEvent.change(within(addForm).getByLabelText('Label'), { target: { value: longLabel } });
    fireEvent.change(within(addForm).getByLabelText(/Min/), { target: { value: '0' } });
    fireEvent.change(within(addForm).getByLabelText(/Max/), { target: { value: '0.2' } });
    fireEvent.click(within(addForm).getByRole('button', { name: 'Add category' }));
    const toast = addToast.mock.calls.map(([message]) => String(message)).find((message) => message.startsWith('Added category'));
    expect(toast).toBeDefined();
    expect(toast!.length).toBeLessThanOrEqual(90);
    expect(toast).toContain('…');
  });
});

describe('WinterSidebarWorkspace window and timeline edits', () => {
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

  it('edits the active window with the same end-after-start check as creation', () => {
    const { store } = renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: 'Edit window Thursday night' }));
    const form = screen.getByRole('form', { name: 'Edit time window' });
    expect(within(form).getByLabelText('Name')).toHaveValue('Thursday night');
    fireEvent.change(within(form).getByLabelText('Ends'), { target: { value: 'Thu Dec 17, 1:00 PM' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('This window ends before it starts');
    expect(selectWinterWindows(store.getState())[0].name).toBe('Thursday night');

    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Thursday late' } });
    fireEvent.change(within(form).getByLabelText('Ends'), { target: { value: 'Fri Dec 18, 9:00 AM' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(windowCard('Thursday late')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('form', { name: 'Edit time window' })).not.toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith('winter_window_updated', 'period');
    expect(selectWinterWindows(store.getState())[0]).toMatchObject({ name: 'Thursday late' });
  });

  it('asks before deleting a window with areas, then deletes it and undoes the whole delete', () => {
    const { store } = renderWorkspace();
    loadSample();
    const areasBefore = store.getState().winter.forecast.areas.filter((area) => area.windowId === 'w1').length;
    expect(areasBefore).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Delete window Thursday night' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(new RegExp(`${areasBefore} areas? drawn in this window`))).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(windowCard('Thursday night')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete window Thursday night' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete window' }));
    expect(screen.queryByRole('button', { name: /^Thursday night/ })).not.toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith('winter_window_deleted', 'period');
    expect(store.getState().winter.forecast.areas.some((area) => area.windowId === 'w1')).toBe(false);
    expect(selectWinterTimelineEntries(store.getState()).find((entry) => entry.id === 't1')?.windowId).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(windowCard('Thursday night')).toBeInTheDocument();
    expect(store.getState().winter.forecast.areas.filter((area) => area.windowId === 'w1')).toHaveLength(areasBefore);
    expect(selectWinterTimelineEntries(store.getState()).find((entry) => entry.id === 't1')?.windowId).toBe('w1');
  });

  it('closes an open window or timeline edit when another forecast replaces the document', () => {
    renderWorkspace();
    loadSample();
    fireEvent.click(screen.getByRole('button', { name: 'Edit window Thursday night' }));
    expect(screen.getByRole('form', { name: 'Edit time window' })).toBeInTheDocument();
    loadSample();
    expect(screen.queryByRole('form', { name: 'Edit time window' })).not.toBeInTheDocument();

    openTab(/^Timeline/);
    fireEvent.click(screen.getByRole('button', { name: 'Edit entry Heavy band sets up near I-35' }));
    expect(screen.getByRole('form', { name: 'Edit timeline entry' })).toBeInTheDocument();
    openTab(/^Forecast/);
    loadSample();
    openTab(/^Timeline/);
    expect(screen.queryByRole('form', { name: 'Edit timeline entry' })).not.toBeInTheDocument();
  });

  it('deletes a window with no areas straight away', () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'New window' }));
    const windowForm = screen.getByRole('form', { name: 'New time window' });
    fireEvent.change(within(windowForm).getByLabelText('Name'), { target: { value: 'Empty window' } });
    fireEvent.click(within(windowForm).getByRole('button', { name: 'Create window' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete window Empty window' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Empty window/ })).not.toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith('winter_window_deleted', 'period');
  });

  it('edits and deletes timeline entries from the Timeline tab', () => {
    const { store } = renderWorkspace();
    loadSample();
    openTab(/^Timeline/);
    fireEvent.click(screen.getByRole('button', { name: 'Edit entry Heavy band sets up near I-35' }));
    const form = screen.getByRole('form', { name: 'Edit timeline entry' });
    expect(within(form).getByLabelText('Entry')).toHaveValue('Heavy band sets up near I-35');
    fireEvent.change(within(form).getByLabelText('Entry'), { target: { value: 'Heavy band sets up near I-35 late' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('Heavy band sets up near I-35 late')).toBeInTheDocument();
    expect(selectWinterTimelineEntries(store.getState()).find((entry) => entry.id === 't2')).toMatchObject({
      title: 'Heavy band sets up near I-35 late',
      windowId: 'w1',
    });
    expect(trackEvent).toHaveBeenCalledWith('winter_timeline_updated', 'linked');

    fireEvent.click(screen.getByRole('button', { name: 'Delete entry Storm exits, cold air rushes in' }));
    expect(screen.queryByText('Storm exits, cold air rushes in')).not.toBeInTheDocument();
    expect(selectWinterTimelineEntries(store.getState()).some((entry) => entry.id === 't5')).toBe(false);
    expect(trackEvent).toHaveBeenCalledWith('winter_timeline_deleted', 'unlinked');
  });
});
