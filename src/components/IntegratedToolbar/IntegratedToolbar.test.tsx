/**
 * Integrated-toolbar test boundary: this suite verifies tab navigation,
 * forecast actions, responsive controls, and toolbar state integration across
 * the shared editor toolbar surface.
 */
import React, { useRef } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { configureStore } from '@reduxjs/toolkit';
import { TabbedIntegratedToolbar } from './IntegratedToolbar';
import { groupTabbedToolbarActions, type TabbedToolbarActionItem } from './TabbedToolbarActions';
import { useForecastWorkspaceController } from '../ForecastWorkspace/useForecastWorkspaceController';
import forecastReducer, { addFeature, setLowProbability } from '../../store/forecastSlice';
import overlaysReducer from '../../store/overlaysSlice';
import type { ForecastMapHandle } from '../Map/ForecastMap';

jest.mock('../CycleManager/CycleHistoryModal', () => () => <div>CycleHistoryModal Mock</div>);
jest.mock('../CycleManager/CopyFromPreviousModal', () => () => <div>CopyFromPreviousModal Mock</div>);
jest.mock('../DrawingTools/ExportModal', () => () => <div>ExportModal Mock</div>);
jest.mock('../OutlookPanel/useOutlookPanelLogic', () => () => ({
  activeOutlookType: 'tornado',
  activeProbability: '2%',
  isSignificant: false,
  significantThreatsEnabled: true,
  probabilities: ['2%', '5%'],
  probabilityHandlers: { '2%': jest.fn(), '5%': jest.fn() },
  outlookTypeHandlers: {
    tornado: jest.fn(),
    wind: jest.fn(),
    hail: jest.fn(),
    categorical: jest.fn(),
    totalSevere: jest.fn(),
    'day4-8': jest.fn(),
  },
  getOutlookTypeEnabled: () => true,
  outlookOpacity: 1,
  handleOutlookOpacityChange: jest.fn(),
  activeProbabilisticHazard: 'tornado',
  otherProbabilisticHazards: ['wind', 'hail'],
  canCopyAllFrom: jest.fn(() => false),
  canCopyProbabilityFrom: jest.fn(() => false),
  handleCopyAllGeometryFrom: jest.fn(),
  handleCopyProbabilityGeometryFrom: jest.fn(),
}));

describe('Tools tab action grouping', () => {
  it('keeps action groups aligned with their toolbar sections', () => {
    const items = ['undo', 'transfer', 'complete', 'reset'].map((key) => ({ key })) as TabbedToolbarActionItem[];

    expect(groupTabbedToolbarActions(items)).toEqual({
      history: [items[0]],
      file: [items[1]],
      completion: [items[2]],
      destructive: [items[3]],
    });
  });
});
jest.mock('../DrawingTools/useExportMap', () => ({
  useExportMap: () => ({
    isExporting: false,
    isModalOpen: false,
    initiateExport: jest.fn(),
    confirmExport: jest.fn(),
    cancelExport: jest.fn(),
  }),
}));
jest.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ user: null }),
}));
jest.mock('../../billing/EntitlementProvider', () => ({
  useEntitlement: () => ({ premiumActive: false }),
}));

const mockAddToast = jest.fn();

const createStore = () => configureStore({
  reducer: {
    forecast: forecastReducer,
    overlays: overlaysReducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware({
    serializableCheck: false,
    immutableCheck: false,
  }),
});

const createFeature = () => ({
  type: 'Feature' as const,
  id: 'feature-1',
  geometry: {
    type: 'Polygon' as const,
    coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
  },
  properties: {
    outlookType: 'tornado' as const,
    probability: '2%',
    isSignificant: false,
  },
});

const ToolbarTestHarness: React.FC<{ workspaceId?: 'severe' | 'custom' }> = ({ workspaceId = 'severe' }) => {
  const mapRef = useRef<ForecastMapHandle | null>(null);
  const controller = useForecastWorkspaceController({
    mapRef,
    addToast: mockAddToast,
    onImportResult: jest.fn(),
    onExportComplete: jest.fn(),
    workspaceId,
  });

  return <TabbedIntegratedToolbar controller={controller} workspaceId={workspaceId} />;
};

const renderToolbar = (store = createStore(), workspaceId: 'severe' | 'custom' = 'severe') => render(
  <MemoryRouter>
    <Provider store={store}>
      <ToolbarTestHarness workspaceId={workspaceId} />
    </Provider>
  </MemoryRouter>
);

describe('TabbedIntegratedToolbar undo/redo buttons', () => {
  beforeEach(() => {
    mockAddToast.mockReset();
  });

  test('renders undo and redo buttons with disabled state from selectors', async () => {
    const user = userEvent.setup();
    renderToolbar();

    await user.click(screen.getByRole('tab', { name: /Tools/i }));

    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
  });

  test('clicking undo and redo dispatches history actions through the toolbar', async () => {
    const user = userEvent.setup();
    const store = createStore();
    store.dispatch(addFeature({ feature: createFeature() }));

    renderToolbar(store);

    await user.click(screen.getByRole('tab', { name: /Tools/i }));

    const undoButton = screen.getByRole('button', { name: 'Undo' });
    const redoButton = screen.getByRole('button', { name: 'Redo' });

    expect(undoButton).toBeEnabled();
    expect(redoButton).toBeDisabled();

    await user.click(undoButton);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Redo' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
  });
});

describe('TabbedIntegratedToolbar completion validation exposure', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test.each([
    [false, false],
    [true, true],
  ])(
    'Complete action visibility follows forecastWorkflowV2 exposure (exposed=%s)',
    async (exposed, visible) => {
      jest.spyOn(require('../../config/flags'), 'flag').mockReturnValue(exposed);
      const user = userEvent.setup();

      renderToolbar();
      await user.click(screen.getByRole('tab', { name: /Tools/i }));

      expect(Boolean(screen.queryByRole('button', { name: 'Complete' }))).toBe(visible);
    }
  );
});

describe('TabbedIntegratedToolbar layout scaffolding', () => {
  /* eslint-disable testing-library/no-node-access -- verifies scroll container DOM structure */
  test('tab row scrolls horizontally with a non-shrinking section track', () => {
    renderToolbar();

    const row = document.querySelector('.tabbed-integrated-toolbar__row');
    expect(row).toHaveClass('overflow-x-auto');

    const track = row?.firstElementChild;
    expect(track).toHaveClass('w-max');
    expect(track).toHaveClass('min-w-full');
  });

  test('toolbar sections contain labels and content without shared shrink classes', () => {
    renderToolbar();

    const sections = document.querySelectorAll('.tabbed-integrated-toolbar__section');
    expect(sections.length).toBeGreaterThan(0);

    sections.forEach((section) => {
      expect(section).toHaveClass('overflow-x-clip');
      expect(section).toHaveClass('shrink-0');
      expect(section.querySelector('.tabbed-integrated-toolbar__section-label-column')).toBeTruthy();
    });
  });

  test('Days tab names its icon buttons and marks the active day as pressed', async () => {
    const user = userEvent.setup();
    renderToolbar();

    await user.click(screen.getByRole('tab', { name: /Days/i }));

    expect(screen.getByRole('button', { name: 'Previous day' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next day' })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Day 1/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Day 2/ })).toHaveAttribute('aria-pressed', 'false');
  });

  test('Days tab forecast strip reserves enough width for all day controls', async () => {
    const user = userEvent.setup();
    renderToolbar();

    await user.click(screen.getByRole('tab', { name: /Days/i }));

    const forecastSection = document.querySelector('.tabbed-integrated-toolbar__section--days');
    expect(forecastSection).toHaveClass('min-w-[518px]');
    expect(forecastSection?.querySelector('.tabbed-integrated-toolbar__day-strip')).not.toHaveClass('min-w-max');
  });

  test('Severe Draw and Layers sections avoid inflated min-width classes so 1440px desktop fits without scrolling', async () => {
    const user = userEvent.setup();
    renderToolbar();

    const typeSection = document.querySelector('.tabbed-integrated-toolbar__section--type');
    const selectionSection = document.querySelector('.tabbed-integrated-toolbar__section--selection');
    const probButton = document.querySelector('.tabbed-integrated-toolbar__probability-button');
    expect(typeSection).not.toHaveClass('min-w-[316px]');
    expect(selectionSection).not.toHaveClass('min-w-[384px]');
    expect(probButton).toHaveClass('min-w-[50px]');

    await user.click(screen.getByRole('tab', { name: /Layers/i }));
    const ghostSection = document.querySelector('.tabbed-integrated-toolbar__section--ghost-layers');
    const baseMapSection = document.querySelector('.tabbed-integrated-toolbar__section--base-map');
    expect(ghostSection).not.toHaveClass('lg:min-w-[620px]');
    expect(baseMapSection).not.toHaveClass('min-w-[330px]');
  });

  test('Tools tab action groups preserve shrink-0, flex-nowrap, gap-2.5, and non-shrinking labels', async () => {
    const user = userEvent.setup();
    renderToolbar();

    await user.click(screen.getByRole('tab', { name: /Tools/i }));

    const groups = document.querySelectorAll('.tabbed-integrated-toolbar__action-group');
    expect(groups.length).toBeGreaterThan(0);

    groups.forEach((group) => {
      expect(group).toHaveClass('shrink-0', 'flex-nowrap', 'items-center', 'gap-2.5');
      const label = group.querySelector('.tabbed-integrated-toolbar__action-group-label');
      expect(label).toHaveClass('shrink-0');
    });
  });
  /* eslint-enable testing-library/no-node-access */
});

describe('custom Draw mode exposure', () => {
  afterEach(() => jest.restoreAllMocks());

  test('keeps hosted Draw UI unchanged with no custom toggle or placeholder', () => {
    jest.spyOn(require('../../config/flags'), 'flag').mockImplementation((feature) => feature !== 'customProducts');
    renderToolbar();
    expect(screen.queryByRole('radiogroup', { name: 'Drawing product' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Saved products/i })).not.toBeInTheDocument();
    expect(screen.getByTitle('Wind')).toBeInTheDocument();
    expect(screen.queryByText(/not available/i)).not.toBeInTheDocument();
  });

  test('keeps Custom controls out of Severe and creates signed-out layers in Custom', async () => {
    jest.spyOn(require('../../config/flags'), 'flag').mockReturnValue(true);
    const user = userEvent.setup();
    const store = createStore();
    const severeRender = renderToolbar(store);
    expect(screen.queryByRole('button', { name: /Saved products/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('custom-draw-panel')).not.toBeInTheDocument();
    expect(screen.getByTitle('Wind')).toBeInTheDocument();

    severeRender.unmount();
    renderToolbar(store, 'custom');
    await user.click(screen.getByRole('tab', { name: /Draw/i }));
    expect(screen.getByTestId('custom-workspace-controls')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Saved products/i })).toBeInTheDocument();
    expect(screen.getByTestId('custom-draw-panel')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add custom layer' }));
    expect(screen.getByLabelText('Layer title')).toHaveValue('Custom Layer 1');
    await user.clear(screen.getByLabelText('Layer title'));
    await user.type(screen.getByLabelText('Layer title'), 'Winter impacts');
    await user.tab();
    expect(screen.getByLabelText('Layer title')).toHaveValue('Winter impacts');
    await user.click(screen.getByRole('tab', { name: /Tools/i }));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await user.click(screen.getByRole('tab', { name: /Draw/i }));
    await waitFor(() => expect(screen.getByLabelText('Layer title')).toHaveValue('Custom Layer 1'));
    await user.click(screen.getByRole('tab', { name: /Tools/i }));
    expect(screen.getByRole('button', { name: 'Redo' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    await user.click(screen.getByRole('tab', { name: /Draw/i }));
    await waitFor(() => expect(screen.getByLabelText('Layer title')).toHaveValue('Winter impacts'));

    expect(screen.queryByTitle('Wind')).not.toBeInTheDocument();
  });
});

describe('TabbedIntegratedToolbar toggle accessibility and low-probability cues', () => {
  test('exposes aria-pressed and data-state on outlook type and probability buttons', () => {
    renderToolbar();

    const torButton = screen.getByRole('button', { name: 'Tor' });
    const windButton = screen.getByRole('button', { name: 'Wind' });
    expect(torButton).toHaveAttribute('aria-pressed', 'true');
    expect(torButton).toHaveAttribute('data-state', 'on');
    expect(windButton).toHaveAttribute('aria-pressed', 'false');
    expect(windButton).toHaveAttribute('data-state', 'off');

    const twoPercentButton = screen.getByRole('button', { name: '2%' });
    const fivePercentButton = screen.getByRole('button', { name: '5%' });
    expect(twoPercentButton).toHaveAttribute('aria-pressed', 'true');
    expect(twoPercentButton).toHaveAttribute('data-state', 'on');
    expect(fivePercentButton).toHaveAttribute('aria-pressed', 'false');
    expect(fivePercentButton).toHaveAttribute('data-state', 'off');
  });

  test('renders a visible non-color Low badge and accessible name suffix matching the visible label when hasLowProb is true', () => {
    const store = createStore();
    store.dispatch(setLowProbability({ outlookType: 'tornado', isLow: true }));
    store.dispatch(setLowProbability({ outlookType: 'wind', isLow: true }));

    renderToolbar(store);

    const lowProbTorButton = screen.getByRole('button', { name: 'Tor, low probability' });
    expect(lowProbTorButton).toHaveAttribute('aria-pressed', 'true');
    expect(lowProbTorButton).toHaveAttribute('title', 'Tornado (Low probability)');
    expect(lowProbTorButton).toHaveTextContent('Tor');
    expect(lowProbTorButton).toHaveTextContent('Low');

    const lowProbWindButton = screen.getByRole('button', { name: 'Wind, low probability' });
    expect(lowProbWindButton).toHaveAttribute('aria-pressed', 'false');
    expect(lowProbWindButton).toHaveTextContent('Low');
    expect(screen.getByRole('button', { name: 'Hail' })).not.toHaveTextContent('Low');
  });

  test('exposes and updates aria-pressed on ghost layer toggles and base map buttons', async () => {
    const user = userEvent.setup();
    const store = createStore();
    store.dispatch(addFeature({
      feature: {
        ...createFeature(),
        id: 'wind-feature-1',
        properties: {
          outlookType: 'wind',
          probability: '5%',
          isSignificant: false,
        },
      },
    }));

    renderToolbar(store);

    await user.click(screen.getByRole('tab', { name: /Layers/i }));

    const ghostWindButton = screen.getByRole('button', { name: /Wind/i });
    expect(ghostWindButton).toHaveAttribute('aria-pressed', 'false');
    await user.click(ghostWindButton);
    expect(screen.getByRole('button', { name: /Wind/i })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: /Wind/i }));
    expect(screen.getByRole('button', { name: /Wind/i })).toHaveAttribute('aria-pressed', 'false');

    const mapButtons = screen
      .getAllByRole('button')
      .filter((button) => button.classList.contains('tabbed-integrated-toolbar__map-button'));
    expect(mapButtons.length).toBeGreaterThan(1);

    const initialActive = mapButtons.find((button) => button.getAttribute('aria-pressed') === 'true');
    const initialInactive = mapButtons.find((button) => button.getAttribute('aria-pressed') === 'false');
    expect(initialActive).toBeDefined();
    expect(initialInactive).toBeDefined();

    await user.click(initialInactive!);
    expect(initialInactive).toHaveAttribute('aria-pressed', 'true');
    expect(initialActive).toHaveAttribute('aria-pressed', 'false');
  });
});
