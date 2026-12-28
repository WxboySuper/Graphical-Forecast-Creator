import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createExampleDoc } from '../core/winterModel';
import { useWinterForecast } from '../core/useWinterForecast';
import type { WinterArea, WinterForecastDoc } from '../core/winterTypes';
import { trackEvent } from '../../../lib/telemetry/events';
import { downloadDataUrl, exportMapAsImage, getFormattedDate } from '../../../utils/exportUtils';
import { WinterBottomWorkspace } from './WinterBottomWorkspace';

const drawnPolygon = { type: 'Polygon', coordinates: [[[-100, 42], [-99, 42], [-99, 43], [-100, 42]]] } as const;
const mockController = {
  doc: createExampleDoc(),
  updateDoc: jest.fn(),
  commitAreas: jest.fn((_updater: (areas: WinterArea[]) => WinterArea[]) => true),
  replaceDoc: jest.fn(),
  undo: jest.fn(),
  redo: jest.fn(),
  canUndo: true,
  canRedo: true,
  tool: 'select',
  setTool: jest.fn(),
  selectedAreaId: null,
  selectArea: jest.fn(),
  setActiveWindowId: jest.fn(),
  setActiveLayerId: jest.fn((_id: string | null) => undefined),
  saveStatus: 'saved',
  lastSaved: null,
  discussionResetKey: 0,
};

jest.mock('../core/useWinterForecast', () => ({ useWinterForecast: jest.fn() }));
jest.mock('../core/useWinterCloud', () => ({
  useWinterCloud: jest.fn(() => ({ cloudState: { plan: 'active', lastCloudSave: null, saving: false }, saveToCloud: jest.fn(), forgetCloudCopy: jest.fn() })),
}));
jest.mock('../../Layout', () => ({ useAppLayout: () => ({ addToast: jest.fn() }) }));
jest.mock('../../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('../../../utils/exportUtils', () => ({
  exportMapAsImage: jest.fn(),
  downloadDataUrl: jest.fn(),
  getFormattedDate: jest.fn(() => '2026-04-22 15:49'),
}));
jest.mock('../../Map/UnofficialBadge', () => () => (
  <div className="unofficial-badge" aria-label="This is an unofficial forecast for educational purposes only">
    <div className="unofficial-badge-inner">Unofficial forecast</div>
  </div>
));
jest.mock('../core/WinterMap', () => ({
  WinterMap: ({ onAreaDrawn, onMapReady }: { onAreaDrawn: (polygon: typeof drawnPolygon) => void; onMapReady?: (map: unknown) => void }) => {
    const React = require('react') as typeof import('react');
    React.useEffect(() => {
      onMapReady?.({ getInteractions: () => ({ getArray: () => [], on: () => undefined, un: () => undefined }) });
    }, [onMapReady]);
    return (
      <>
        <button type="button" onClick={() => onAreaDrawn(drawnPolygon)}>Finish map drawing</button>
        <button type="button" onClick={() => onMapReady?.({ getInteractions: () => ({ getArray: () => [], on: () => undefined, un: () => undefined }) })}>Ready map</button>
      </>
    );
  },
}));

describe('WinterBottomWorkspace', () => {
  beforeEach(() => {
    jest.mocked(useWinterForecast).mockReturnValue(mockController as unknown as ReturnType<typeof useWinterForecast>);
    jest.mocked(trackEvent).mockClear();
    jest.mocked(exportMapAsImage).mockReset();
    jest.mocked(downloadDataUrl).mockClear();
    jest.mocked(getFormattedDate).mockReturnValue('2026-04-22 15:49');
  });

  it('keeps the Windows tab wording in the bottom layout, where that tab exists', async () => {
    jest.mocked(useWinterForecast).mockReturnValue({
      ...mockController,
      doc: { ...mockController.doc, windows: [], activeWindowId: null },
    } as unknown as ReturnType<typeof useWinterForecast>);
    render(<WinterBottomWorkspace />);
    expect(await screen.findByRole('tabpanel', { name: 'Map' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Areas' }));
    expect(screen.getByText('Create a time window in the Windows tab to draw areas.')).toBeInTheDocument();
  });

  it('renders the workspace and switches map controls and surfaces', async () => {
    render(<WinterBottomWorkspace />);

    expect(await screen.findByRole('tabpanel', { name: 'Map' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Windows' }));
    expect(screen.getByRole('region', { name: 'Time windows' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Layers' }));
    expect(screen.getByRole('region', { name: 'Layers' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Categories' }));
    expect(screen.getByRole('region', { name: 'Categories' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Discussion' }));
    expect(screen.getByRole('textbox', { name: 'Forecast discussion' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Timeline' }));
    expect(screen.getByRole('region', { name: 'Storm timeline' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Map' }));
    expect(screen.getByRole('tabpanel', { name: 'Map' })).toBeInTheDocument();
  });

  it('hands completed map drawings into the shared forecast history hook', async () => {
    render(<WinterBottomWorkspace />);

    fireEvent.click(await screen.findByRole('button', { name: 'Finish map drawing' }));
    await waitFor(() => expect(mockController.commitAreas).toHaveBeenCalledWith(expect.any(Function)));
    const updateAreas = mockController.commitAreas.mock.calls.at(-1)?.[0];
    expect(updateAreas?.(mockController.doc.areas)).toEqual(expect.arrayContaining([
      expect.objectContaining({ windowId: mockController.doc.activeWindowId, geometry: drawnPolygon }),
    ]));
  });

  it('keeps the map and unfinished window form mounted while tabs change', async () => {
    render(<WinterBottomWorkspace />);
    const windowsTab = screen.getByRole('tab', { name: 'Windows' });
    fireEvent.click(windowsTab);
    fireEvent.click(screen.getByRole('button', { name: 'New window' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Late snow band' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Layers' }));
    fireEvent.click(windowsTab);
    expect(screen.getByLabelText('Name')).toHaveValue('Late snow band');
    expect(screen.getByRole('button', { name: 'Finish map drawing', hidden: true })).toBeInTheDocument();
  });

  it('provides named compact actions and linked, keyboard-operable tabs', () => {
    render(<WinterBottomWorkspace />);
    expect(screen.getByRole('button', { name: 'Save / JSON' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument();
    const mapTab = screen.getByRole('tab', { name: 'Map' });
    expect(mapTab).toHaveAttribute('aria-controls', 'winter-surface-panel-map');
    fireEvent.keyDown(mapTab, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Discussion' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Discussion' }), { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Timeline' })).toHaveAttribute('aria-selected', 'true');
  });

  it('passes null when the drawing layer placeholder is selected', () => {
    render(<WinterBottomWorkspace />);
    fireEvent.change(screen.getByLabelText('Drawing layer'), { target: { value: '' } });
    expect(mockController.setActiveLayerId).toHaveBeenCalledWith(null);
  });

  it('loads the sample with its native inches unit instead of the current unit', () => {
    jest.mocked(useWinterForecast).mockReturnValue({
      ...mockController,
      doc: { ...createExampleDoc(), amountUnit: 'centimeters' },
    } as unknown as ReturnType<typeof useWinterForecast>);
    jest.mocked(mockController.replaceDoc).mockClear();
    render(<WinterBottomWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Save / JSON' }));
    const dialog = screen.getByRole('dialog', { name: 'Save, JSON & Export' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Load the sample storm' }));
    expect(mockController.replaceDoc).toHaveBeenCalledWith(expect.objectContaining({ amountUnit: 'inches' }));
  });

  it('exposes unit and layer controls and edits area probability in the bottom layout', async () => {
    jest.mocked(mockController.commitAreas).mockClear();
    jest.mocked(useWinterForecast).mockReturnValue({ ...mockController, selectedAreaId: 'p8' } as unknown as ReturnType<typeof useWinterForecast>);
    render(<WinterBottomWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Layers' }));
    expect(screen.getByLabelText('Amount units')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit layer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete layer' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Areas' }));
    fireEvent.change(screen.getByLabelText(/Probability/), { target: { value: '65' } });
    await waitFor(() => expect(mockController.commitAreas).toHaveBeenCalled());
    const updateAreas = mockController.commitAreas.mock.calls.at(-1)?.[0];
    expect(updateAreas?.(mockController.doc.areas).find((area) => area.id === 'p8')?.threshold).toBe(65);
  });

  it('returns to the select tool when side-by-side compare opens and exits', () => {
    jest.mocked(mockController.setTool).mockClear();
    render(<WinterBottomWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Windows' }));
    fireEvent.click(screen.getByRole('button', { name: 'Side by side' }));
    expect(mockController.setTool).toHaveBeenCalledWith('select');
    jest.mocked(mockController.setTool).mockClear();
    fireEvent.click(screen.getAllByRole('button', { name: 'Exit side by side' })[0]);
    expect(mockController.setTool).toHaveBeenCalledWith('select');
  });

  it('keeps the unofficial forecast notice visible in side-by-side compare', () => {
    render(<WinterBottomWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Windows' }));
    fireEvent.click(screen.getByRole('button', { name: 'Side by side' }));

    const notices = screen.getAllByLabelText('This is an unofficial forecast for educational purposes only');
    expect(notices.at(-1)).toBeVisible();
  });

  it('adds windows and linked timeline entries through the shared controller update', () => {
    jest.mocked(mockController.updateDoc).mockClear();
    render(<WinterBottomWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Windows' }));
    fireEvent.click(screen.getByRole('button', { name: 'New window' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Bottom window' } });
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: 'Fri 7:00 PM' } });
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: 'Sat 1:00 AM' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create window' }));
    const windowUpdater = jest.mocked(mockController.updateDoc).mock.calls.at(-1)?.[0];
    const nextDoc = windowUpdater?.(mockController.doc);
    expect(nextDoc?.windows).toContainEqual(expect.objectContaining({
      name: 'Bottom window', type: 'period', starts: 'Fri 7:00 PM', ends: 'Sat 1:00 AM',
    }));

    fireEvent.click(screen.getByRole('tab', { name: 'Timeline' }));
    fireEvent.click(screen.getByRole('button', { name: /Add entry/ }));
    const timelineForm = screen.getByRole('form', { name: 'New timeline entry' });
    fireEvent.change(within(timelineForm).getByLabelText('When'), { target: { value: 'Sat 2:00 AM' } });
    fireEvent.change(within(timelineForm).getByLabelText('Entry'), { target: { value: 'Bottom note' } });
    fireEvent.change(within(timelineForm).getByLabelText(/Linked window/), { target: { value: 'w3' } });
    fireEvent.click(within(timelineForm).getByRole('button', { name: 'Add entry' }));
    const timelineUpdater = jest.mocked(mockController.updateDoc).mock.calls.at(-1)?.[0];
    expect(timelineUpdater?.(mockController.doc).timeline).toContainEqual(expect.objectContaining({
      title: 'Bottom note', time: 'Sat 2:00 AM', windowId: 'w3',
    }));
  });

  it('edits and deletes windows through the shared controller update', () => {
    jest.mocked(mockController.updateDoc).mockClear();
    jest.mocked(trackEvent).mockClear();
    render(<WinterBottomWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Windows' }));

    fireEvent.click(screen.getByRole('button', { name: 'Edit window Thursday night' }));
    const windowForm = screen.getByRole('form', { name: 'Edit time window' });
    fireEvent.change(within(windowForm).getByLabelText('Name'), { target: { value: 'Thursday late' } });
    fireEvent.click(within(windowForm).getByRole('button', { name: 'Save changes' }));
    const renameUpdater = jest.mocked(mockController.updateDoc).mock.calls.at(-1)?.[0];
    expect(renameUpdater?.(mockController.doc).windows[0]).toMatchObject({ id: 'w1', name: 'Thursday late' });
    expect(trackEvent).toHaveBeenCalledWith('winter_window_updated', 'period');

    fireEvent.click(screen.getByRole('button', { name: 'Delete window Thursday night' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete window' }));
    const deleteUpdater = jest.mocked(mockController.updateDoc).mock.calls.at(-1)?.[0];
    const afterDelete = (deleteUpdater as ((doc: WinterForecastDoc) => WinterForecastDoc) | undefined)?.(mockController.doc);
    expect(afterDelete?.windows.some((window) => window.id === 'w1')).toBe(false);
    expect(afterDelete?.areas.some((area) => area.windowId === 'w1')).toBe(false);
    expect(afterDelete?.timeline.find((entry) => entry.id === 't1')?.windowId).toBeNull();
    expect(trackEvent).toHaveBeenCalledWith('winter_window_deleted', 'period');

  });

  it('deletes a timeline entry through the shared controller update', () => {
    jest.mocked(mockController.updateDoc).mockClear();
    jest.mocked(trackEvent).mockClear();
    render(<WinterBottomWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Timeline' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete entry Storm exits, cold air rushes in' }));
    const entryUpdater = jest.mocked(mockController.updateDoc).mock.calls.at(-1)?.[0];
    const afterEntryDelete = (entryUpdater as ((doc: WinterForecastDoc) => WinterForecastDoc) | undefined)?.(mockController.doc);
    expect(afterEntryDelete?.timeline.some((entry) => entry.id === 't5')).toBe(false);
    expect(trackEvent).toHaveBeenCalledWith('winter_timeline_deleted', 'unlinked');
  });

  it('returns to the map before exporting, so the capture is never of a hidden map', async () => {
    render(<WinterBottomWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Discussion' }));

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    expect(screen.getByTestId('winter-map-export-root')).toBeVisible();
  });

  it('renders host header controls next to Save and Export', () => {
    render(<WinterBottomWorkspace headerExtra={<span>Layout switch slot</span>} />);
    expect(screen.getByText('Layout switch slot')).toBeInTheDocument();
  });

  it('exports the bottom layout map through the shared modal with the expanded legend', async () => {
    jest.mocked(exportMapAsImage).mockResolvedValue('data:image/jpeg;base64,bottom');
    render(<WinterBottomWorkspace />);
    await screen.findByRole('button', { name: 'Finish map drawing' });
    fireEvent.click(screen.getByRole('button', { name: 'Ready map' }));

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const exportDialog = screen.getByRole('dialog', { name: 'Export Forecast Image' });
    const exportRoot = screen.getByTestId('winter-map-export-root');
    const legend = within(exportRoot).getByRole('complementary', { name: 'Map legend', hidden: true });
    expect(legend).toHaveTextContent('Snowfall total');
    expect(within(exportRoot).getByRole('button', { name: 'Hide legend', hidden: true })).toHaveAttribute('aria-expanded', 'true');
    expect(within(exportRoot).getByLabelText('This is an unofficial forecast for educational purposes only')).toBeInTheDocument();

    fireEvent.click(within(exportDialog).getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(exportMapAsImage).toHaveBeenCalledTimes(1));
    expect(exportMapAsImage).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        title: undefined,
        format: 'jpeg',
        includeLegendAndStatus: true,
        legendSelector: '.winter-legend__panel',
        exportRootSelector: '.winter-map-export-root',
        hiddenSelectors: ['.winter-legend__toggle'],
      }),
    );
    expect(downloadDataUrl).toHaveBeenCalledWith(
      'data:image/jpeg;base64,bottom',
      'winter-forecast-map-2026-04-22 15:49.jpg',
    );
    expect(trackEvent).toHaveBeenCalledWith('winter_exported', 'jpeg');
  });

  it('marks failed local saves with the error status class', () => {
    jest.mocked(useWinterForecast).mockReturnValue({ ...mockController, saveStatus: 'error' } as unknown as ReturnType<typeof useWinterForecast>);
    render(<WinterBottomWorkspace />);
    const saveStatus = screen.getAllByRole('status').find((element) => element.textContent?.includes('Save failed'));
    expect(saveStatus).toHaveClass('is-error');
  });

  it('reduces map and dock minimums in short landscape viewports', () => {
    const styles = readFileSync(join(__dirname, 'WinterBottomWorkspace.css'), 'utf8').replace(/\r\n/g, '\n');
    expect(styles).toContain('@media (max-height: 480px)');
    expect(styles).toContain('.winter-bottom__map {\n    min-height: 72px;');
    expect(styles).toContain('.winter-bottom__dock {\n    max-height: 50vh;');
  });

  it('sizes the dock to its content so the map keeps the space', () => {
    const styles = readFileSync(join(__dirname, 'WinterBottomWorkspace.css'), 'utf8').replace(/\r\n/g, '\n');
    const dockRules = styles.match(/\.winter-bottom__dock \{[^}]*\}/g) ?? [];
    expect(dockRules.length).toBeGreaterThan(0);
    dockRules.forEach((rule) => {
      expect(rule).not.toMatch(/flex-basis|min-height|flex: 0 0 \d/);
    });
  });
});
