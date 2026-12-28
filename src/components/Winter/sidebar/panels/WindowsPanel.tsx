/** Forecast rail section: named time windows (period or event) and side-by-side compare entry. */
import React, { useState } from 'react';
import { Clock, Columns2, Pencil, Plus, Trash2 } from 'lucide-react';
import { formatWindowTime } from '../../core/winterModel';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../../ui/dialog';
import { Button } from '../../../ui/button';
import { areasInWindow, timelineLinksToWindow, type WindowEditInput } from '../../core/winterWindowEdits';
import type { WinterForecastDoc, WinterWindow, WinterWindowType } from '../../core/winterTypes';
import { WindowForm } from './WindowForm';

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
  /** The open form: `editing` is the window being edited, or null for a new one. Null when no form is open. */
  const [form, setForm] = useState<{ editing: WinterWindow | null } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<WinterWindow | null>(null);
  const activeWindow = doc.windows.find((window) => window.id === doc.activeWindowId) ?? null;

  const closeForm = (): void => setForm(null);

  const removeWindow = (window: WinterWindow): void => {
    if (form?.editing?.id === window.id) closeForm();
    setPendingDelete(null);
    onRemoveWindow(window.id);
  };

  const requestDelete = (window: WinterWindow): void => {
    if (areasInWindow(doc, window.id).length > 0) {
      setPendingDelete(window);
      return;
    }
    removeWindow(window);
  };

  const submitNew = (input: NewWindowInput): void => {
    onAddWindow(input);
    closeForm();
  };

  const submitEdit = (input: WindowEditInput): void => {
    onUpdateWindow(input);
    closeForm();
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
          <button type="button" className="winter-btn winter-btn--small winter-btn--primary-soft" onClick={() => setForm({ editing: null })}>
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
        <WindowActions window={activeWindow} onEdit={() => setForm({ editing: activeWindow })} onDelete={() => requestDelete(activeWindow)} />
      ) : null}

      <WindowDeleteDialog
        window={pendingDelete}
        areaCount={pendingDelete ? areasInWindow(doc, pendingDelete.id).length : 0}
        linkCount={pendingDelete ? timelineLinksToWindow(doc, pendingDelete.id).length : 0}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => { if (pendingDelete) removeWindow(pendingDelete); }}
      />

      {form ? (
        <WindowForm
          key={form.editing?.id ?? 'new'}
          editing={form.editing}
          existingCount={doc.windows.length}
          onSubmitNew={submitNew}
          onSubmitEdit={submitEdit}
          onCancel={closeForm}
        />
      ) : null}
    </section>
  );
};

export default WindowsPanel;
