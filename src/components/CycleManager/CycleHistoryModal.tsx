/**
 * Saved-cycle history modal. It selects cycle history, renders the list and
 * detail actions, and reports open, restore, and delete events to its parent.
 */
import React, { useRef, useState } from 'react';
import { useSelector, useDispatch, useStore } from 'react-redux';
import type { RootState } from '../../store';
import {
  selectSavedCyclesForActiveWorkspace,
  selectForecastCycle,
  saveCurrentCycle,
  loadSavedCycle,
  deleteSavedCycle,
} from '../../store/forecastSlice';
import { useAppLayout } from '../Layout/AppLayout';
import ModalPortal from '../ui/ModalPortal';
import './CycleHistoryModal.css';
import CycleHistoryModalDialog, { type CycleHistoryConfirmAction } from './CycleHistoryModalDialog';
import { deferCloseAfterConfirm } from './cycleHistoryModalUtils';
import { useCycleHistoryModalKeyboard } from './useCycleHistoryModalKeyboard';
import SeasonReportDialog from './SeasonReportDialog';
import { buildSeasonReport } from '../../utils/seasonReport';
import { selectSavedCycles } from '../../store/forecastSlice';
import { getSavedCycleWorkspaceId } from '../../store/forecastSliceSelectors';

interface CycleHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export { deferCloseAfterConfirm } from './cycleHistoryModalUtils';

/** Modal for browsing, saving, loading, and deleting saved forecast cycles. */
const CycleHistoryModal: React.FC<CycleHistoryModalProps> = ({ isOpen, onClose }) => {
  const dispatch = useDispatch();
  const store = useStore<RootState>();
  const { addToast } = useAppLayout();
  const visibleSavedCycles = useSelector(selectSavedCyclesForActiveWorkspace) ?? [];
  const currentCycle = useSelector(selectForecastCycle);
  const allSavedCycles = useSelector(selectSavedCycles) ?? [];

  const [showSaveForm, setShowSaveForm] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const modalRef = useRef<HTMLDivElement>(null);
  const [confirmAction, setConfirmAction] = useState<CycleHistoryConfirmAction | null>(null);
  const [showSeasonReport, setShowSeasonReport] = useState(false);

  /** Dismisses the nested confirmation dialog without acting. */
  function handleDismissConfirm(): void {
    setConfirmAction(null);
  }

  useCycleHistoryModalKeyboard({
    isOpen,
    modalRef,
    confirmAction,
    nestedModalOpen: showSeasonReport,
    onClose,
    onDismissConfirm: handleDismissConfirm,
  });

  if (!isOpen) return null;

  /** Persists the current forecast cycle with an optional label. */
  function handleSaveCurrent(): void {
    dispatch(saveCurrentCycle({ label: newLabel.trim() || undefined }));
    setNewLabel('');
    setShowSaveForm(false);
    addToast('Cycle saved successfully!', 'success');
  }

  /** Prompts before replacing the active cycle with a saved one. */
  function handleLoadCycle(cycleId: string): void {
    if (!visibleSavedCycles.some((cycle) => cycle.id === cycleId)) {
      return;
    }
    setConfirmAction({
      title: 'Load Cycle',
      message: 'Load this cycle? Unsaved changes to your current cycle will be lost.',
      onConfirm: () => {
        const cycleIsStillVisible = selectSavedCyclesForActiveWorkspace(store.getState())
          .some((cycle) => cycle.id === cycleId);
        if (!cycleIsStillVisible) {
          addToast('This cycle is no longer available in the active workspace.', 'error');
          setConfirmAction(null);
          return;
        }
        dispatch(loadSavedCycle(cycleId));
        addToast('Cycle loaded!', 'success');
        setConfirmAction(null);
        deferCloseAfterConfirm(onClose);
      },
    });
  }

  /** Prompts before deleting a saved cycle permanently. */
  function handleDeleteCycle(cycleId: string): void {
    if (!visibleSavedCycles.some((cycle) => cycle.id === cycleId)) {
      return;
    }
    setConfirmAction({
      title: 'Delete Cycle',
      message: 'Delete this saved cycle permanently?',
      onConfirm: () => {
        dispatch(deleteSavedCycle(cycleId));
        setConfirmAction(null);
      },
    });
  }

  /** Opens the load-cycle confirmation dialog for the clicked saved cycle. */
  function handleCycleLoadClick(event: React.MouseEvent<HTMLButtonElement>): void {
    const cycleId = event.currentTarget.dataset.cycleId;
    if (!cycleId) {
      return;
    }

    handleLoadCycle(cycleId);
  }

  /** Opens the delete-cycle confirmation dialog for the clicked saved cycle. */
  function handleCycleDeleteClick(event: React.MouseEvent<HTMLButtonElement>): void {
    const cycleId = event.currentTarget.dataset.cycleId;
    if (!cycleId) {
      return;
    }

    handleDeleteCycle(cycleId);
  }

  /** Reveals the optional-label save form. */
  function handleOpenSaveForm(): void {
    setShowSaveForm(true);
  }

  /** Updates the optional label for the cycle being saved. */
  function handleNewLabelChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setNewLabel(event.target.value);
  }

  /** Hides the save form and clears the draft label. */
  function handleCancelSaveForm(): void {
    setShowSaveForm(false);
    setNewLabel('');
  }

  return (
    <ModalPortal>
      {/* skipcq: JS-0415 */}
      <CycleHistoryModalDialog
        modalRef={modalRef}
        currentCycle={currentCycle}
        savedCycles={visibleSavedCycles}
        showSaveForm={showSaveForm}
        newLabel={newLabel}
        confirmAction={confirmAction}
        onClose={onClose}
        onOpenSaveForm={handleOpenSaveForm}
        onNewLabelChange={handleNewLabelChange}
        onSaveCurrent={handleSaveCurrent}
        onCancelSaveForm={handleCancelSaveForm}
        onLoadClick={handleCycleLoadClick}
        onDeleteClick={handleCycleDeleteClick}
        onOpenSeasonReport={() => setShowSeasonReport(true)}
        onCancelConfirm={handleDismissConfirm}
      />
      {showSeasonReport ? (
        <SeasonReportDialog
          summary={buildSeasonReport(
            allSavedCycles.filter((cycle) => getSavedCycleWorkspaceId(cycle) === 'severe'),
            new Date().getFullYear(),
          )}
          onClose={() => setShowSeasonReport(false)}
        />
      ) : null}
    </ModalPortal>
  );
};

export default CycleHistoryModal;
