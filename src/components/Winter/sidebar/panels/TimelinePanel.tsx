/** Timeline rail tab: storm timeline entries with optional links to a time window. */
import React, { useEffect, useRef, useState } from 'react';
import { Link2, Minus, Pencil, Plus, Trash2 } from 'lucide-react';
import type { WinterForecastDoc, WinterTimelineEntry } from '../../core/winterTypes';
import type { TimelineEditInput } from '../../core/winterWindowEdits';

export interface NewTimelineInput {
  time: string;
  title: string;
  note: string;
  windowId: string | null;
}

export interface TimelinePanelProps {
  doc: WinterForecastDoc;
  onAddTimelineEntry: (input: NewTimelineInput) => void;
  onUpdateTimelineEntry: (input: TimelineEditInput) => void;
  onRemoveTimelineEntry: (id: string) => void;
  onSelectWindow: (id: string) => void;
}

/** Edit and Delete for one entry, in the same row style the layer editor uses. */
const TimelineEntryActions: React.FC<{ entry: WinterTimelineEntry; onEdit: () => void; onDelete: () => void }> = ({ entry, onEdit, onDelete }) => (
  <div className="winter-layer-actions">
    <button type="button" className="winter-btn winter-btn--small" onClick={onEdit} aria-label={`Edit entry ${entry.title}`}>
      <Pencil aria-hidden="true" />
      <span>Edit</span>
    </button>
    <button type="button" className="winter-btn winter-btn--small winter-btn--danger" onClick={onDelete} aria-label={`Delete entry ${entry.title}`}>
      <Trash2 aria-hidden="true" />
      <span>Delete</span>
    </button>
  </div>
);

// @codescene(disable:"Complex Method", disable:"Large Method")
export const TimelinePanel: React.FC<TimelinePanelProps> = ({ doc, onAddTimelineEntry, onUpdateTimelineEntry, onRemoveTimelineEntry, onSelectWindow }) => {
  const [timelineFormOpen, setTimelineFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tlTime, setTlTime] = useState('');
  const [tlTitle, setTlTitle] = useState('');
  const [tlNote, setTlNote] = useState('');
  const [tlWindowId, setTlWindowId] = useState('');
  const tlTimeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (timelineFormOpen) tlTimeRef.current?.focus();
  }, [timelineFormOpen]);

  const resetForm = (): void => {
    setTlTime('');
    setTlTitle('');
    setTlNote('');
    setTlWindowId('');
    setEditingId(null);
    setTimelineFormOpen(false);
  };

  const openNewForm = (): void => {
    resetForm();
    setTimelineFormOpen(true);
  };

  const openEditForm = (entry: WinterTimelineEntry): void => {
    setTlTime(entry.time);
    setTlTitle(entry.title);
    setTlNote(entry.note);
    setTlWindowId(entry.windowId ?? '');
    setEditingId(entry.id);
    setTimelineFormOpen(true);
  };

  const removeEntry = (entry: WinterTimelineEntry): void => {
    if (editingId === entry.id) resetForm();
    onRemoveTimelineEntry(entry.id);
  };

  const submitTimeline = (event: React.FormEvent): void => {
    event.preventDefault();
    const windowId = doc.windows.some((window) => window.id === tlWindowId) ? tlWindowId : null;
    const fields = {
      time: tlTime.trim() || 'Time TBD',
      title: tlTitle.trim() || 'Untitled entry',
      note: tlNote.trim(),
      windowId,
    };
    if (editingId) onUpdateTimelineEntry({ id: editingId, ...fields });
    else onAddTimelineEntry(fields);
    resetForm();
  };

  const timelineEntries: WinterTimelineEntry[] = doc.timeline;

  return (
    <section className="winter-section" aria-label="Storm timeline">
      <div className="winter-section__head">
        <div>
          <h2 className="winter-section__title">Storm timeline</h2>
          <p className="winter-section__hint">Entries can link to a window, or stand on their own.</p>
        </div>
        <button type="button" className="winter-btn winter-btn--small winter-btn--primary-soft" onClick={openNewForm}>
          <Plus aria-hidden="true" />
          <span>Add entry</span>
        </button>
      </div>

      {timelineEntries.length === 0 ? (
        <p className="winter-empty">No timeline entries yet. Add what you expect to happen as the storm unfolds.</p>
      ) : (
        <ol className="winter-timeline">
          {timelineEntries.map((entry) => {
            const linked = doc.windows.find((window) => window.id === entry.windowId);
            return (
              <li key={entry.id} className="winter-timeline__item">
                <span className="winter-timeline__dot" aria-hidden="true" />
                <div className="winter-timeline__top">
                  <span className="winter-timeline__time">{entry.time}</span>
                  {linked ? (
                    <button type="button" className="winter-timeline__link" title="Open this window" onClick={() => onSelectWindow(linked.id)}>
                      <Link2 aria-hidden="true" />{linked.name}
                    </button>
                  ) : (
                    <span className="winter-timeline__link is-none"><Minus aria-hidden="true" />No window linked</span>
                  )}
                </div>
                <div className="winter-timeline__title">{entry.title}</div>
                {entry.note ? <p className="winter-timeline__note">{entry.note}</p> : null}
                <TimelineEntryActions entry={entry} onEdit={() => openEditForm(entry)} onDelete={() => removeEntry(entry)} />
              </li>
            );
          })}
        </ol>
      )}

      {timelineFormOpen ? (
        <form className="winter-form" onSubmit={submitTimeline} aria-label={editingId ? 'Edit timeline entry' : 'New timeline entry'}>
          <div className="winter-field-row">
            <label className="winter-field">
              <span>When</span>
              <input ref={tlTimeRef} type="text" value={tlTime} placeholder="Thu 6:00 PM" onChange={(event) => setTlTime(event.target.value)} />
            </label>
            <label className="winter-field">
              <span>Linked window <em>optional</em></span>
              <select value={tlWindowId} onChange={(event) => setTlWindowId(event.target.value)}>
                <option value="">No window linked</option>
                {doc.windows.map((window) => <option key={window.id} value={window.id}>{window.name}</option>)}
              </select>
            </label>
          </div>
          <label className="winter-field">
            <span>Entry</span>
            <input type="text" value={tlTitle} placeholder="e.g. Snow band develops" onChange={(event) => setTlTitle(event.target.value)} />
          </label>
          <label className="winter-field">
            <span>Note <em>optional</em></span>
            <textarea rows={2} value={tlNote} placeholder="What are you watching?" onChange={(event) => setTlNote(event.target.value)} />
          </label>
          <div className="winter-form__actions">
            <button type="submit" className="winter-btn winter-btn--small winter-btn--primary">{editingId ? 'Save changes' : 'Add entry'}</button>
            <button type="button" className="winter-btn winter-btn--small" onClick={resetForm}>Cancel</button>
          </div>
        </form>
      ) : null}
    </section>
  );
};

export default TimelinePanel;
