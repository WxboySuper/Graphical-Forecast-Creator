/** Forecast rail section: named time windows (period or event) and side-by-side compare entry. */
import React, { useEffect, useRef, useState } from 'react';
import { Clock, Columns2, Pencil, Plus, Trash2 } from 'lucide-react';
import { formatWindowTime } from '../../core/winterModel';
import { isReversedWinterRange } from '../../core/winterFreeTextTime';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../../ui/dialog';
import { Button } from '../../../ui/button';
import { areasInWindow, timelineLinksToWindow, type WindowEditInput } from '../../core/winterWindowEdits';
import type { WinterForecastDoc, WinterWindow, WinterWindowType } from '../../core/winterTypes';

export interface NewWindowInput {
  name: string;
  type: WinterWindowType;
  starts: string;
  ends: string;
}

export interface WindowsPanelProps {
  doc: WinterForecastDoc;
  compareOpen: boolean;
  onToggleCompare: () => void;
  onSelectWindow: (id: string) => void;
  onAddWindow: (input: NewWindowInput) => void;
  onUpdateWindow: (input: WindowEditInput) => void;
  onRemoveWindow: (id: string) => void;
}

/** Deleting a window with areas asks first, because the areas go with it. */
const WindowDeleteDialog: React.FC<{ window: WinterWindow | null; areaCount: number; linkCount: number; onCancel: () => void; onConfirm: () => void }> = ({
  window,
  areaCount,
  linkCount,
  onCancel,
  onConfirm,
}) => {
  const areaText = `${areaCount} area${areaCount === 1 ? '' : 's'}`;
  const linkText = linkCount > 0 ? ` ${linkCount} timeline entr${linkCount === 1 ? 'y' : 'ies'} linked to it will stay and lose the link.` : '';
  return (
    <Dialog open={window !== null} onOpenChange={(isOpen) => { if (!isOpen) onCancel(); }}>
      <DialogContent className="winter-dialog">
        <DialogHeader>
          <DialogTitle>Delete &ldquo;{window?.name}&rdquo;?</DialogTitle>
          <DialogDescription>
            This deletes {areaText} drawn in this window across every layer.{linkText} Undo is available afterward.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button variant="destructive" onClick={onConfirm}>Delete window</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Edit and Delete for the active window, in the same row the layer editor uses. */
const WindowActions: React.FC<{ window: WinterWindow; onEdit: () => void; onDelete: () => void }> = ({ window, onEdit, onDelete }) => (
  <div className="winter-layer-actions">
    <button type="button" className="winter-btn winter-btn--small" onClick={onEdit} aria-label={`Edit window ${window.name}`}>
      <Pencil aria-hidden="true" />
      <span>Edit window</span>
    </button>
    <button type="button" className="winter-btn winter-btn--small winter-btn--danger" onClick={onDelete} aria-label={`Delete window ${window.name}`}>
      <Trash2 aria-hidden="true" />
      <span>Delete window</span>
    </button>
  </div>
);

// @codescene(disable:"Complex Method", disable:"Large Method")
export const WindowsPanel: React.FC<WindowsPanelProps> = ({
  doc,
  compareOpen,
  onToggleCompare,
  onSelectWindow,
  onAddWindow,
  onUpdateWindow,
  onRemoveWindow,
}) => {
  const [windowFormOpen, setWindowFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<WinterWindowType>('period');
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('');
  const [formError, setFormError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<WinterWindow | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const activeWindow = doc.windows.find((window) => window.id === doc.activeWindowId) ?? null;

  useEffect(() => {
    if (windowFormOpen) nameRef.current?.focus();
  }, [windowFormOpen]);

  const resetForm = (): void => {
    setName('');
    setType('period');
    setStarts('');
    setEnds('');
    setEditingId(null);
    setFormError('');
    setWindowFormOpen(false);
  };

  const openNewForm = (): void => {
    resetForm();
    setWindowFormOpen(true);
  };

  const openEditForm = (window: WinterWindow): void => {
    setName(window.name);
    setType(window.type);
    setStarts(window.starts);
    setEnds(window.ends);
    setEditingId(window.id);
    setFormError('');
    setWindowFormOpen(true);
  };

  const submitWindow = (event: React.FormEvent): void => {
    event.preventDefault();
    if (type === 'period' && isReversedWinterRange({ starts, ends })) {
      setFormError('This window ends before it starts. Check the Starts and Ends times.');
      return;
    }
    const fields = {
      type,
      starts: starts.trim() || (type === 'event' ? 'Time TBD' : 'Start TBD'),
      ends: type === 'event' ? '' : (ends.trim() || 'End TBD'),
    };
    if (editingId) {
      const existing = doc.windows.find((window) => window.id === editingId);
      if (existing) onUpdateWindow({ id: editingId, name: name.trim() || existing.name, ...fields });
    } else {
      onAddWindow({ name: name.trim() || `Window ${doc.windows.length + 1}`, ...fields });
    }
    resetForm();
  };

  const requestDelete = (window: WinterWindow): void => {
    if (areasInWindow(doc, window.id).length > 0) {
      setPendingDelete(window);
      return;
    }
    removeWindow(window);
  };

  const removeWindow = (window: WinterWindow): void => {
    if (editingId === window.id) resetForm();
    setPendingDelete(null);
    onRemoveWindow(window.id);
  };

  return (
    <section className="winter-section" aria-label="Time windows">
      <div className="winter-section__head">
        <div>
          <h2 className="winter-section__title">Time windows</h2>
          <p className="winter-section__hint">Name your own periods or events. Overlaps and gaps are allowed.</p>
        </div>
        <div className="winter-section__actions">
          <button
            type="button"
            className={`winter-btn winter-btn--small${compareOpen ? ' is-active' : ''}`}
            aria-pressed={compareOpen}
            disabled={doc.windows.length === 0}
            onClick={onToggleCompare}
          >
            <Columns2 aria-hidden="true" />
            <span>{compareOpen ? 'Exit side by side' : 'Side by side'}</span>
          </button>
          <button type="button" className="winter-btn winter-btn--small winter-btn--primary-soft" onClick={openNewForm}>
            <Plus aria-hidden="true" />
            <span>New window</span>
          </button>
        </div>
      </div>

      {doc.windows.length === 0 ? (
        <p className="winter-empty">No windows yet. Create a period or event window to start your forecast.</p>
      ) : (
        <div className="winter-window-list">
          {doc.windows.map((window) => {
            const active = window.id === doc.activeWindowId && !compareOpen;
            const areaCount = doc.areas.filter((area) => area.windowId === window.id).length;
            return (
              <button
                key={window.id}
                type="button"
                className={`winter-window-card${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => onSelectWindow(window.id)}
              >
                <span className="winter-window-card__top">
                  <span className="winter-window-card__name">{window.name}</span>
                  <span className={`winter-pill winter-pill--${window.type}`}>{window.type === 'event' ? 'Event' : 'Period'}</span>
                </span>
                <span className="winter-window-card__time"><Clock aria-hidden="true" />{formatWindowTime(window)}</span>
                <span className="winter-window-card__meta">
                  {areaCount} area{areaCount === 1 ? '' : 's'}{window.id === doc.activeWindowId ? ' · active' : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {activeWindow ? (
        <WindowActions window={activeWindow} onEdit={() => openEditForm(activeWindow)} onDelete={() => requestDelete(activeWindow)} />
      ) : null}

      <WindowDeleteDialog
        window={pendingDelete}
        areaCount={pendingDelete ? areasInWindow(doc, pendingDelete.id).length : 0}
        linkCount={pendingDelete ? timelineLinksToWindow(doc, pendingDelete.id).length : 0}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => { if (pendingDelete) removeWindow(pendingDelete); }}
      />

      {windowFormOpen ? (
        <form className="winter-form" onSubmit={submitWindow} aria-label={editingId ? 'Edit time window' : 'New time window'}>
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
            <div className="winter-field-row">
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
            <button type="submit" className="winter-btn winter-btn--small winter-btn--primary">{editingId ? 'Save changes' : 'Create window'}</button>
            <button type="button" className="winter-btn winter-btn--small" onClick={resetForm}>Cancel</button>
          </div>
        </form>
      ) : null}
    </section>
  );
};

export default WindowsPanel;
