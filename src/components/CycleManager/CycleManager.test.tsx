/**
 * Cycle-manager test boundary: this suite verifies saved-cycle dialogs,
 * restore/copy actions, deletion flows, and cycle-manager state transitions
 * through the user-facing component contract.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import CycleHistoryModal from './CycleHistoryModal';
import CopyFromPreviousModal from './CopyFromPreviousModal';
import forecastReducer, { type ForecastState, type SavedCycle } from '../../store/forecastSlice';
import { AppLayoutContext } from '../Layout/AppLayout';

type ConfirmationModalMockProps = {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
};

// Mock child components
jest.mock('../DrawingTools/ConfirmationModal', () => {
  const ConfirmationModalMock = ({ isOpen, title, message, onConfirm, onCancel }: ConfirmationModalMockProps) =>
    isOpen ? (
      <div data-testid="confirmation-modal">
        <h2>{title}</h2>
        <p>{message}</p>
        <button onClick={onConfirm}>Confirm</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    ) : null;

  return {
    __esModule: true,
    default: ConfirmationModalMock,
  };
});

// Mock fileUtils
jest.mock('../../utils/fileUtils', () => ({
  readForecastImportFile: jest.fn().mockResolvedValue({ cycleDate: '2026-04-21', outlooks: {} }),
  validateForecastData: jest.fn(() => true),
  cloneForecastCycle: jest.fn((cycle) => JSON.parse(JSON.stringify(cycle))),
  cloneForecastDay: jest.fn((day) => JSON.parse(JSON.stringify(day)))
}));
const mockValidateForecastData = jest.requireMock('../../utils/fileUtils').validateForecastData as jest.Mock;
const mockReadForecastImportFile = jest.requireMock('../../utils/fileUtils').readForecastImportFile as jest.Mock;

jest.mock('../../utils/forecastTransfer/nativeImportUtils', () => ({
  resolveNativeFileContent: jest.fn((data) => ({
    workspaceId: 'severe',
    forecastCycle: {
      cycleDate: '2026-04-21',
      currentDay: 1,
      days: {},
      ...data,
    },
  })),
}));

type ForecastStateOverrides = {
  forecastCycle?: Partial<ForecastState['forecastCycle']>;
  drawingState?: Partial<ForecastState['drawingState']>;
  currentMapView?: Partial<ForecastState['currentMapView']>;
  isSaved?: boolean;
  emergencyMode?: boolean;
  savedCycles?: ForecastState['savedCycles'];
  historyByDay?: ForecastState['historyByDay'];
};

const baseForecastState: ForecastState = {
  cycleGeneration: 1,
  workspaceId: 'severe',
  forecastCycle: {
    currentDay: 1,
    cycleDate: '2026-04-20',
    days: {},
  },
  drawingState: {
    activeOutlookType: 'tornado',
    activeProbability: '2%',
    isSignificant: false,
  },
  currentMapView: {
    center: [39.8283, -98.5795],
    zoom: 4,
  },
  isSaved: true,
  emergencyMode: false,
  savedCycles: [],
  historyByDay: {},
  discussionDraftsByScope: {},
  discussionDraftsByWorkspace: {},
  customEditor: { activeLayerId: null, activeCategoryId: null },
  isWorkflowActive: false,
  completionValidation: { lastResult: null, showCompletionModal: false, omittedDays: {} },
  outlookVersionSnapshots: [],
  autoCategoricalError: null,
  lastTrimResult: null,
};

const buildStore = (overrides: ForecastStateOverrides = {}) => {
  const forecastState: ForecastState = {
    ...baseForecastState,
    ...overrides,
    forecastCycle: {
      ...baseForecastState.forecastCycle,
      ...overrides.forecastCycle,
    },
    drawingState: {
      ...baseForecastState.drawingState,
      ...overrides.drawingState,
    },
    currentMapView: {
      ...baseForecastState.currentMapView,
      ...overrides.currentMapView,
    },
    savedCycles: overrides.savedCycles ?? baseForecastState.savedCycles,
    historyByDay: overrides.historyByDay ?? baseForecastState.historyByDay,
  };

  return configureStore({
    reducer: {
      forecast: forecastReducer,
    },
    preloadedState: {
      forecast: forecastState,
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ serializableCheck: false, immutableCheck: false }),
  });
};

const mockAddToast = jest.fn();
const mockAppLayoutValue = { addToast: mockAddToast };

const renderWithForecastStore = (
  ui: React.ReactElement,
  overrides: ForecastStateOverrides = {},
) => {
  const store = buildStore(overrides);

  return {
    store,
    ...render(
      <Provider store={store}>
        <AppLayoutContext.Provider value={mockAppLayoutValue}>
          {ui}
        </AppLayoutContext.Provider>
      </Provider>
    ),
  };
};

const renderCycleHistoryModal = (
  props: Partial<React.ComponentProps<typeof CycleHistoryModal>> = {},
  overrides: ForecastStateOverrides = {},
) => renderWithForecastStore(
  <CycleHistoryModal isOpen onClose={jest.fn()} {...props} />,
  overrides,
);

const renderCopyFromPreviousModal = (onClose = jest.fn()) =>
  renderWithForecastStore(<CopyFromPreviousModal isOpen onClose={onClose} />);

const openCycleSaveForm = () => {
  fireEvent.click(screen.getByRole('button', { name: /Save Current Cycle/i }));
};

describe('CycleManager Components', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('CycleHistoryModal', () => {
    it('renders nothing when closed', () => {
      render(
        <Provider store={buildStore()}>
          <AppLayoutContext.Provider value={mockAppLayoutValue}>
            <CycleHistoryModal isOpen={false} onClose={jest.fn()} />
          </AppLayoutContext.Provider>
        </Provider>
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByTestId('cycle-history-modal')).not.toBeInTheDocument();
    });

    it('GFC-WEB-G: portals the modal shell to document.body with notranslate', () => {
      renderCycleHistoryModal();
      const root = screen.getByTestId('cycle-history-modal');
      expect(root).toBeInTheDocument();
      expect(root).toHaveClass('notranslate');
    });

    it('renders header and empty state when open with no cycles', () => {
      renderCycleHistoryModal();
      expect(screen.getByRole('heading', { name: /Saved Cycles/i })).toBeInTheDocument();
      expect(screen.getByText(/No saved cycles yet/i)).toBeInTheDocument();
    });

    it('opens an honest empty year report from cycle history', () => {
      renderCycleHistoryModal();
      fireEvent.click(screen.getByRole('button', { name: /Year in Forecasting/i }));

      expect(screen.getByRole('dialog', { name: /Year in Forecasting/i })).toBeInTheDocument();
      expect(screen.getByText(/No saved forecasts are available for this period on this device/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Export PNG/i })).toBeDisabled();
      expect(screen.getByText(/report uses saved severe cycle history available on this device/i)).toBeInTheDocument();

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: /Year in Forecasting/i })).not.toBeInTheDocument();
      expect(screen.getByTestId('cycle-history-modal')).toBeInTheDocument();
    });

    it('allows saving the current cycle', () => {
      renderCycleHistoryModal();

      openCycleSaveForm();
      const input = screen.getByPlaceholderText(/Optional label/i);
      fireEvent.change(input, { target: { value: 'New Test Cycle' } });
      
      fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
      expect(mockAddToast).toHaveBeenCalledWith(expect.stringContaining('saved successfully'), 'success');
    });

    it('handles saving with empty label', () => {
      renderCycleHistoryModal();

      openCycleSaveForm();
      fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
      expect(mockAddToast).toHaveBeenCalledWith(expect.stringContaining('saved successfully'), 'success');
    });

    it('allows cancelling the save form', () => {
      renderCycleHistoryModal();

      openCycleSaveForm();
      fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));
      expect(screen.queryByPlaceholderText(/Optional label/i)).not.toBeInTheDocument();
    });

    it('renders saved cycles and allows loading', async () => {
      const savedCycles = [
        {
          id: 'cycle-1',
          timestamp: '2026-04-20T10:00:00Z',
          cycleDate: '2026-04-20',
          label: 'Test Cycle',
          forecastCycle: { currentDay: 1, cycleDate: '2026-04-20', days: {} },
          stats: { forecastDays: 2, totalOutlooks: 1, totalFeatures: 5 },
        },
      ];
      const onClose = jest.fn();
      
      renderCycleHistoryModal({ onClose }, { savedCycles });

      expect(screen.getByText(/Test Cycle/i)).toBeInTheDocument();
      expect(screen.getByText(/2 forecast days/i)).toBeInTheDocument();
      
      fireEvent.click(screen.getByRole('button', { name: /Load/i }));
      expect(screen.getByTestId('confirmation-modal')).toBeInTheDocument();
      fireEvent.click(screen.getByText('Confirm'));
      expect(mockAddToast).toHaveBeenCalledWith('Cycle loaded!', 'success');
      await waitFor(() => expect(onClose).toHaveBeenCalled());
    });

    it('renders cycle with single day summary', () => {
      const savedCycles = [
        {
          id: 'cycle-1',
          timestamp: '2026-04-20T10:00:00Z',
          cycleDate: '2026-04-20',
          label: 'Single Day',
          forecastCycle: { currentDay: 1, cycleDate: '2026-04-20', days: {} },
          stats: { forecastDays: 1, totalOutlooks: 1, totalFeatures: 5 },
        },
      ];
      renderCycleHistoryModal({}, { savedCycles });

      expect(screen.getByText(/1 forecast day/i)).toBeInTheDocument();
    });

    it('allows deleting a cycle', () => {
      const savedCycles = [{ id: 'cycle-1', timestamp: '2026-04-20T10:00:00Z', cycleDate: '2026-04-20', label: 'To Delete', forecastCycle: {}, stats: {} }];
      
      renderCycleHistoryModal({}, { savedCycles });

      fireEvent.click(screen.getByTitle('Delete this cycle'));
      fireEvent.click(screen.getByText('Confirm'));
      expect(screen.queryByTestId('confirmation-modal')).not.toBeInTheDocument();
    });

    it('handles Escape key to close modal', () => {
      const onClose = jest.fn();
      renderCycleHistoryModal({ onClose });

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onClose).toHaveBeenCalled();
    });

    it('traps focus with Tab and Shift+Tab', () => {
      renderCycleHistoryModal();

      const focusable = screen.getAllByRole('button');
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      last.focus();
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(first).toHaveFocus();

      first.focus();
      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
      expect(last).toHaveFocus();
    });

    it('returns focus to the opener when the modal closes', () => {
      const Harness = () => {
        const [open, setOpen] = React.useState(false);
        return (
          <>
            <button type="button" onClick={() => setOpen(true)}>Open history</button>
            <CycleHistoryModal isOpen={open} onClose={() => setOpen(false)} />
          </>
        );
      };
      renderWithForecastStore(<Harness />);
      const opener = screen.getByText('Open history');
      opener.focus();
      fireEvent.click(opener);
      expect(screen.getByRole('button', { name: 'Close cycle history modal' })).toHaveFocus();

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByTestId('cycle-history-modal')).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
    });

    it('does not move focus when the stacked confirm opens, and wraps Tab when focus is outside the modal', () => {
      const savedCycles = [{ id: 'cycle-1', timestamp: '2026-04-20T10:00:00Z', cycleDate: '2026-04-20', label: 'To Delete', forecastCycle: { currentDay: 1, cycleDate: '2026-04-20', days: {} }, stats: { forecastDays: 1, totalOutlooks: 0, totalFeatures: 0 } }] as unknown as SavedCycle[];
      renderCycleHistoryModal({}, { savedCycles });

      const deleteButton = screen.getByTitle('Delete this cycle');
      deleteButton.focus();
      fireEvent.click(deleteButton);
      expect(screen.getByTestId('confirmation-modal')).toBeInTheDocument();
      // The real confirm (Radix) takes focus itself; the history modal must not pull it back to its first button.
      expect(deleteButton).toHaveFocus();

      fireEvent.click(screen.getByText('Confirm'));
      expect(screen.queryByTestId('confirmation-modal')).not.toBeInTheDocument();
      expect(document.body).toHaveFocus();
      fireEvent.keyDown(window, { key: 'Tab' });
      const buttons = screen.getAllByRole('button');
      expect(buttons[0]).toHaveFocus();
    });
  });

  describe('CopyFromPreviousModal', () => {
    it('renders file input and day selectors when open', () => {
      renderCopyFromPreviousModal();
      expect(screen.getByText(/Copy from Previous Cycle/i)).toBeInTheDocument();
    });

    it('handles successful file loading', async () => {
      renderCopyFromPreviousModal();

      const file = new File(['{"cycleDate": "2026-04-21", "outlooks": {}}'], 'forecast.json', { type: 'application/json' });
      const input = screen.getByLabelText(/Load Forecast File:/i);

      // Trigger file load
      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => {
        expect(screen.getByText(/✓ Loaded: forecast.json/iu)).toBeInTheDocument();
      });

      // Now test copying
      fireEvent.click(screen.getByRole('button', { name: /Copy Features/i }));
      expect(mockAddToast).toHaveBeenCalledWith(expect.stringContaining('Copied Day'), 'success');
    });

    it('handles file parsing errors', async () => {
      mockReadForecastImportFile.mockRejectedValueOnce(new Error('Invalid JSON'));
      renderCopyFromPreviousModal();

      const file = new File(['invalid json'], 'bad.json', { type: 'application/json' });
      const input = screen.getByLabelText(/Load Forecast File:/i);

      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => {
        expect(mockAddToast).toHaveBeenCalledWith(expect.stringContaining('Failed to load forecast file'), 'error');
      });
    });

    it('rejects parseable but invalid forecast files', async () => {
      mockValidateForecastData.mockReturnValueOnce(false);
      renderCopyFromPreviousModal();

      const file = new File(['{"not": "a forecast"}'], 'invalid-shape.json', { type: 'application/json' });
      fireEvent.change(screen.getByLabelText(/Load Forecast File:/i), { target: { files: [file] } });

      await waitFor(() => {
        expect(mockAddToast).toHaveBeenCalledWith(
          expect.stringContaining('Failed to load forecast file'),
          'error'
        );
      });
    });

    it('traps focus with Tab and Shift+Tab', () => {
      renderCopyFromPreviousModal();

      // When no cycle is loaded, only Cancel and disabled Copy are in tab order
      const cancelBtn = screen.getByRole('button', { name: /cancel/i });
      cancelBtn.focus();
      fireEvent.keyDown(window, { key: 'Tab' });
      expect(cancelBtn).not.toHaveFocus();
      fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
      expect(cancelBtn).toHaveFocus();
    });


    it('closes on Escape key', () => {
      const onClose = jest.fn();
      renderCopyFromPreviousModal(onClose);

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onClose).toHaveBeenCalled();
    });
  });
});
