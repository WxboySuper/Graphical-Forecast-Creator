/**
 * Copy-from-previous-cycle modal: this component lets users choose a source
 * cycle/day and confirm copying forecast features into the active editor. It
 * owns dialog selection and feedback while copy semantics and Redux mutation
 * remain in the store boundary.
 */
import { formatShortCycleDate } from '../../utils/cycleDate';
import React, { useRef, useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import type { RootState } from '../../store';
import { selectCurrentDay, copyFeaturesFromPrevious } from '../../store/forecastSlice';
import { DayType, ForecastCycle } from '../../types/outlooks';
import type { ForecastWorkspaceId } from '../../config/forecastWorkspaces';
import { readForecastImportFile, validateForecastData, validateForecastDataReason } from '../../utils/fileUtils';
import { resolveNativeFileContent } from '../../utils/forecastTransfer/nativeImportUtils';
import { useAppLayout } from '../Layout/AppLayout';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';
import './CopyFromPreviousModal.css';

interface CopyFromPreviousModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const DAYS: DayType[] = [1, 2, 3, 4, 5, 6, 7, 8];

/**
 * True for failures that name an exact ownership or envelope problem. Those are
 * shown verbatim so a user can tell an unknown workspace or a corrupt envelope
 * apart from an ordinary unparseable file.
 */
const isSpecificOwnershipError = (message: string): boolean =>
  message.startsWith('This forecast belongs to ')
  || message.startsWith('This workflow package declares')
  || message.startsWith('This forecast envelope')
  || message.startsWith('This workspace forecast')
  || message.startsWith('This package labels an untagged legacy forecast');

/** Reads a forecast file with its owning workspace and import notes so dispatch can re-check. */
export const parseForecastFileWithOwner = async (file: File, workspaceId: ForecastWorkspaceId): Promise<{ cycle: ForecastCycle; workspaceId: ForecastWorkspaceId; warnings: string[] }> => {
  const parsed = await readForecastImportFile(file);
  if (!validateForecastData(parsed)) {
    // Surface the specific reason when validation has one: an unknown owner or a
    // corrupt envelope is actionable, "invalid file" is not.
    throw new Error(validateForecastDataReason(parsed) ?? 'Invalid GFC forecast file.');
  }
  const resolved = resolveNativeFileContent(parsed);
  if (resolved.workspaceId !== workspaceId) {
    throw new Error(`This forecast belongs to the ${resolved.workspaceId} workspace.`);
  }
  return { cycle: resolved.forecastCycle, workspaceId: resolved.workspaceId, warnings: resolved.warnings ?? [] };
};

/** Reads and parses a GFC JSON forecast file into a ForecastCycle object. */
export const parseForecastFile = async (file: File, workspaceId: ForecastWorkspaceId): Promise<ForecastCycle> => {
  const parsed = await parseForecastFileWithOwner(file, workspaceId);
  return parsed.cycle;
};

type SelectedForecastFileLoad = {
  file: File;
  workspaceId: ForecastWorkspaceId;
  isCurrentLoad: () => boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  setLoadedCycle: (cycle: ForecastCycle | null) => void;
  setLoadedWorkspaceId: (workspaceId: ForecastWorkspaceId | null) => void;
  setLoadedFileName: (fileName: string) => void;
  addToast: ReturnType<typeof useAppLayout>['addToast'];
};

/** Loads one selected file and discards its result if a newer selection won. */
const loadSelectedForecastFile = async ({
  file,
  workspaceId,
  isCurrentLoad,
  fileInputRef,
  setLoadedCycle,
  setLoadedWorkspaceId,
  setLoadedFileName,
  addToast,
}: SelectedForecastFileLoad): Promise<void> => {
  try {
    const parsed = await parseForecastFileWithOwner(file, workspaceId);
    if (!isCurrentLoad()) return;
    setLoadedCycle(parsed.cycle);
    setLoadedWorkspaceId(parsed.workspaceId);
    setLoadedFileName(file.name);
    parsed.warnings.forEach((warning) => addToast(warning, 'warning'));
  } catch (error) {
    if (!isCurrentLoad()) return;
    const message = error instanceof Error && isSpecificOwnershipError(error.message)
      ? error.message
      : 'Failed to load forecast file. Please ensure it\'s a valid GFC JSON file.';
    addToast(message, 'error');
  } finally {
    if (isCurrentLoad() && fileInputRef.current) fileInputRef.current.value = '';
  }
};

type CopyModalHeaderProps = {
  onClose: () => void;
};

/** Renders the copy-modal title bar and close control. */
const CopyModalHeader: React.FC<CopyModalHeaderProps> = ({ onClose }) => (
  <div className="copy-modal-header">
    <h2 id="copy-previous-title">Copy from Previous Cycle</h2>
    <button className="copy-modal-close" onClick={onClose} aria-label="Close copy from previous modal">✕</button>
  </div>
);

type CopyFileSectionProps = {
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  loadedCycle: ForecastCycle | null;
  loadedFileName: string;
  onFileLoad: (event: React.ChangeEvent<HTMLInputElement>) => void;
};

/** Renders the forecast-file picker and loaded-file summary. */
const CopyFileSection: React.FC<CopyFileSectionProps> = ({
  fileInputRef,
  loadedCycle,
  loadedFileName,
  onFileLoad,
}) => (
  <div className="copy-form-group">
    <label htmlFor="file-upload">Load Forecast File:</label>
    <input
      id="file-upload"
      ref={fileInputRef}
      type="file"
      accept=".json"
      onChange={onFileLoad}
      className="copy-file-input"
    />
    {loadedCycle && (
      <div className="copy-loaded-info">
        ✓ Loaded: {loadedFileName} (Cycle Date: {formatShortCycleDate(loadedCycle.cycleDate)})
      </div>
    )}
  </div>
);

type CopyDaySelectorProps = {
  id: string;
  label: string;
  value: DayType;
  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => void;
};

/** Renders one day selector used by the source and target copy controls. */
const CopyDaySelector: React.FC<CopyDaySelectorProps> = ({ id, label, value, onChange }) => (
  <div className="copy-form-group">
    <label htmlFor={id}>{label}</label>
    <select id={id} value={value} onChange={onChange} className="copy-select">
      {DAYS.map((day) => (
        <option key={day} value={day}>
          Day {day}
        </option>
      ))}
    </select>
  </div>
);

type CopyDaysSectionProps = {
  sourceDay: DayType;
  targetDay: DayType;
  onSourceDayChange: (event: React.ChangeEvent<HTMLSelectElement>) => void;
  onTargetDayChange: (event: React.ChangeEvent<HTMLSelectElement>) => void;
};

/** Renders the paired source and target day selectors. */
const CopyDaysSection: React.FC<CopyDaysSectionProps> = ({
  sourceDay,
  targetDay,
  onSourceDayChange,
  onTargetDayChange,
}) => (
  <div className="copy-days-row">
    <CopyDaySelector id="source-day" label="From Day:" value={sourceDay} onChange={onSourceDayChange} />
    <div className="copy-arrow">→</div>
    <CopyDaySelector
      id="target-day"
      label="To Day (Current Cycle):"
      value={targetDay}
      onChange={onTargetDayChange}
    />
  </div>
);

/** Renders the conversion note shown before copying previous-cycle features. */
const CopyInfoBox: React.FC = () => (
  <div className="copy-info-box">
    <strong>Note:</strong> This will copy outlook features from the loaded file to your current cycle.
    The system will automatically convert outlook types when copying between days with different formats
    (e.g., Day 4-8 → Day 3, Day 3 → Day 2). Existing features on the target day will be replaced.
  </div>
);

type CopyModalFooterProps = {
  disabled: boolean;
  onClose: () => void;
  onCopy: () => void;
};

/** Renders cancel and copy actions for the copy-modal footer. */
const CopyModalFooter: React.FC<CopyModalFooterProps> = ({ disabled, onClose, onCopy }) => (
  <div className="copy-modal-footer">
    <button className="copy-btn-cancel" onClick={onClose}>
      Cancel
    </button>
    <button className="copy-btn-copy" onClick={onCopy} disabled={disabled}>
      Copy Features
    </button>
  </div>
);

// Component for the "Copy from Previous Cycle" modal, which allows users to load a forecast file from a previous cycle and copy features from a selected day in that file to a selected day in the current cycle. The modal includes file input for loading the forecast, dropdowns for selecting source and target days, and handles the copying logic while providing feedback through toast notifications. It also implements accessibility features such as focus trapping and keyboard navigation.
const CopyFromPreviousModal: React.FC<CopyFromPreviousModalProps> = ({ isOpen, onClose }) => {
  const dispatch = useDispatch();
  const { addToast } = useAppLayout();
  const currentDay = useSelector(selectCurrentDay);
  const workspaceId = useSelector((state: RootState) => state.forecast.workspaceId);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileLoadSequenceRef = useRef(0);
  const { setModalRef } = useModalFocusTrap({ active: isOpen, onClose });

  const [loadedCycle, setLoadedCycle] = useState<ForecastCycle | null>(null);
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState<ForecastWorkspaceId | null>(null);
  const [loadedFileName, setLoadedFileName] = useState<string>('');
  const [sourceDay, setSourceDay] = useState<DayType>(1);
  const [targetDay, setTargetDay] = useState<DayType>(currentDay);

  if (!isOpen) return null;

  // Handler for file selection when loading a forecast from JSON, which reads the selected file and parses it as a ForecastCycle object. It updates the local state with the loaded cycle and file name, and shows error toasts if the file cannot be read or parsed correctly. After handling the file, it resets the file input value to allow for loading the same file again if needed.
  const handleFileLoad = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const loadSequence = ++fileLoadSequenceRef.current;

    setLoadedCycle(null);
    setLoadedWorkspaceId(null);
    setLoadedFileName('');

    void loadSelectedForecastFile({
      file,
      workspaceId,
      isCurrentLoad: () => loadSequence === fileLoadSequenceRef.current,
      fileInputRef,
      setLoadedCycle,
      setLoadedWorkspaceId,
      setLoadedFileName,
      addToast,
    });
  };

  // Handler for copying features from the loaded cycle's source day to the current cycle's target day. It checks if a cycle is loaded, then dispatches the copyFeaturesFromPrevious action with the selected source and target days. After copying, it shows a success toast notification and closes the modal.
  const handleCopy = () => {
    if (!loadedCycle) {
      addToast('Please load a forecast file first.', 'warning');
      return;
    }
    if (loadedWorkspaceId !== null && loadedWorkspaceId !== workspaceId) {
      addToast(`This forecast belongs to the ${loadedWorkspaceId} workspace.`, 'error');
      return;
    }

    dispatch(copyFeaturesFromPrevious({
      sourceCycle: loadedCycle,
      sourceDay,
      targetDay
    }));

    addToast(`Copied Day ${sourceDay} features to current cycle Day ${targetDay}.`, 'success');
    onClose();
  };

  // Handlers for day selection changes
  const handleSourceDayChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSourceDay(Number(e.target.value) as DayType);
  };

  // Note: The target day defaults to the currently selected day in the app, but the user can change it to any day. The copy logic will handle converting features appropriately based on the source and target day formats.
  const handleTargetDayChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setTargetDay(Number(e.target.value) as DayType);
  };

  return (
    <>
      <div className="copy-modal-overlay" onClick={onClose} />
      <div
        className="copy-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="copy-previous-title"
        ref={setModalRef}
      >
        <CopyModalHeader onClose={onClose} />
        <div className="copy-modal-body">
          <CopyFileSection
            fileInputRef={fileInputRef}
            loadedCycle={loadedCycle}
            loadedFileName={loadedFileName}
            onFileLoad={handleFileLoad}
          />
          <CopyDaysSection
            sourceDay={sourceDay}
            targetDay={targetDay}
            onSourceDayChange={handleSourceDayChange}
            onTargetDayChange={handleTargetDayChange}
          />
          <CopyInfoBox />
        </div>
        <CopyModalFooter disabled={!loadedCycle} onClose={onClose} onCopy={handleCopy} />
      </div>
    </>
  );
};

export default CopyFromPreviousModal;
