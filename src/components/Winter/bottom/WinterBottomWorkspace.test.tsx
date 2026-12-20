import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createExampleDoc } from '../core/winterModel';
import { useWinterForecast } from '../core/useWinterForecast';
import { WinterBottomWorkspace } from './WinterBottomWorkspace';

const drawnPolygon = { type: 'Polygon', coordinates: [[[-100, 42], [-99, 42], [-99, 43], [-100, 42]]] } as const;
const mockController = {
  doc: createExampleDoc(),
  updateDoc: jest.fn(),
  commitAreas: jest.fn(() => true),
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
  setActiveLayerId: jest.fn(),
  saveStatus: 'saved',
  lastSaved: null,
  discussionResetKey: 0,
};

jest.mock('../core/useWinterForecast', () => ({ useWinterForecast: jest.fn() }));
jest.mock('../../Layout', () => ({ useAppLayout: () => ({ addToast: jest.fn() }) }));
jest.mock('../../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('../../Map/UnofficialBadge', () => () => <div>Unofficial forecast</div>);
jest.mock('../core/WinterMap', () => ({
  WinterMap: ({ onAreaDrawn }: { onAreaDrawn: (polygon: typeof drawnPolygon) => void }) => (
    <button type="button" onClick={() => onAreaDrawn(drawnPolygon)}>Finish map drawing</button>
  ),
}));

describe('WinterBottomWorkspace', () => {
  beforeEach(() => {
    jest.mocked(useWinterForecast).mockReturnValue(mockController as unknown as ReturnType<typeof useWinterForecast>);
  });

  it('renders the map surface and switches the bottom tabs', async () => {
    render(<WinterBottomWorkspace />);

    expect(await screen.findByRole('region', { name: 'Winter forecast map' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Windows' }));
    expect(screen.getByRole('region', { name: 'Time windows' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Layers' }));
    expect(screen.getByRole('region', { name: 'Layers' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Categories' }));
    expect(screen.getByRole('region', { name: 'Categories' })).toBeInTheDocument();
  });

  it('switches the Map, Discussion, and Timeline surfaces', async () => {
    render(<WinterBottomWorkspace />);

    await screen.findByRole('region', { name: 'Winter forecast map' });
    fireEvent.click(screen.getByRole('tab', { name: 'Discussion' }));
    expect(screen.getByRole('textbox', { name: 'Forecast discussion' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Timeline' }));
    expect(screen.getByRole('region', { name: 'Storm timeline' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Map' }));
    expect(screen.getByRole('region', { name: 'Winter forecast map' })).toBeInTheDocument();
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
});
