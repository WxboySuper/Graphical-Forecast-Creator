/** New and edit form for a Winter time window. The panel mounts it fresh per open, so its fields start from the window being edited. */
import React, { useEffect, useRef, useState } from 'react';
import { isReversedWinterRange } from '../../core/winterFreeTextTime';
import type { WinterWindow, WinterWindowType } from '../../core/winterTypes';
import type { WindowEditInput } from '../../core/winterWindowEdits';
import type { NewWindowInput } from './WindowsPanel';

/** Fills blank Starts and Ends with placeholders; an event has no end. */
export const windowFieldsFromForm = (type: WinterWindowType, starts: string, ends: string): Omit<NewWindowInput, 'name'> => ({
  type,
  starts: starts.trim() || (type === 'event' ? 'Time TBD' : 'Start TBD'),
  ends: type === 'event' ? '' : (ends.trim() || 'End TBD'),
});

export interface WindowFormProps {
  /** The window being edited, or null for a new window. */
  editing: WinterWindow | null;
  /** Windows already in the forecast, which numbers an unnamed new window. */
  existingCount: number;
  onSubmitNew: (input: NewWindowInput) => void;
  onSubmitEdit: (input: WindowEditInput) => void;
  onCancel: () => void;
}

// @codescene(disable:"Complex Method")
export const WindowForm: React.FC<WindowFormProps> = ({ editing, existingCount, onSubmitNew, onSubmitEdit, onCancel }) => {
  const [name, setName] = useState(editing?.name ?? '');
  const [type, setType] = useState<WinterWindowType>(editing?.type ?? 'period');
  const [starts, setStarts] = useState(editing?.starts ?? '');
  const [ends, setEnds] = useState(editing?.ends ?? '');
  const [formError, setFormError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const submitWindow = (event: React.FormEvent): void => {
    event.preventDefault();
    if (type === 'period' && isReversedWinterRange({ starts, ends })) {
      setFormError('This window ends before it starts. Check the Starts and Ends times.');
      return;
    }
    const fields = windowFieldsFromForm(type, starts, ends);
    if (editing) onSubmitEdit({ id: editing.id, name: name.trim() || editing.name, ...fields });
    else onSubmitNew({ name: name.trim() || `Window ${existingCount + 1}`, ...fields });
  };

  return (
    <form className="winter-form" onSubmit={submitWindow} aria-label={editing ? 'Edit time window' : 'New time window'}>
      <label className="winter-field">
        <span>Name</span>
        <input ref={nameRef} type="text" value={name} placeholder="e.g. Friday night band" onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="winter-field">
        <span>Type</span>
        <select value={type} onChange={(event) => setType(event.target.value === 'event' ? 'event' : 'period')}>
          <option value="period">Period (start and end)</option>
          <option value="event">Event (single time)</option>
        </select>
      </label>
      {type === 'event' ? (
        <label className="winter-field">
          <span>When</span>
          <input type="text" value={starts} placeholder="Sat 4:00 PM" onChange={(event) => setStarts(event.target.value)} />
        </label>
      ) : (
        <div className="winter-field-row winter-field-row--window">
          <label className="winter-field">
            <span>Starts</span>
            <input type="text" value={starts} placeholder="Fri 7:00 AM" onChange={(event) => setStarts(event.target.value)} />
          </label>
          <label className="winter-field">
            <span>Ends</span>
            <input type="text" value={ends} placeholder="Sat 1:00 PM" onChange={(event) => setEnds(event.target.value)} />
          </label>
        </div>
      )}
      {formError && type === 'period' && isReversedWinterRange({ starts, ends }) ? <p className="winter-form__error" role="alert">{formError}</p> : null}
      <div className="winter-form__actions">
        <button type="submit" className="winter-btn winter-btn--small winter-btn--primary">{editing ? 'Save changes' : 'Create window'}</button>
        <button type="button" className="winter-btn winter-btn--small" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
};

export default WindowForm;
