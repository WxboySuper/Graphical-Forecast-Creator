// @codescene(disable:"Complex Method", disable:"Overall Code Complexity", disable:"Complex Conditional", disable:"Large Method", disable:"Bumpy Road Ahead")
/** Timeline rail tab: storm timeline entries with optional links to a time window. */
import React, { useEffect, useRef, useState } from 'react';
import { Link2, Minus, Plus } from 'lucide-react';
import type { WinterForecastDoc, WinterTimelineEntry } from '../../core/winterTypes';

export interface NewTimelineInput {
  time: string;
  title: string;
  note: string;
  windowId: string | null;
}

export interface TimelinePanelProps {
  doc: WinterForecastDoc;
  onAddTimelineEntry: (input: NewTimelineInput) => void;
  onSelectWindow: (id: string) => void;
}

export const TimelinePanel: React.FC<TimelinePanelProps> = ({ doc, onAddTimelineEntry, onSelectWindow }) => {
  const [timelineFormOpen, setTimelineFormOpen] = useState(false);
  const [tlTime, setTlTime] = useState('');
  const [tlTitle, setTlTitle] = useState('');
  const [tlNote, setTlNote] = useState('');
  const [tlWindowId, setTlWindowId] = useState('');
  const tlTimeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (timelineFormOpen) tlTimeRef.current?.focus();
  }, [timelineFormOpen]);

  const submitTimeline = (event: React.FormEvent): void => {
    event.preventDefault();
    const windowId = doc.windows.some((window) => window.id === tlWindowId) ? tlWindowId : null;
    onAddTimelineEntry({
      time: tlTime.trim() || 'Time TBD',
      title: tlTitle.trim() || 'Untitled entry',
      note: tlNote.trim(),
      windowId,
    });
    setTlTime('');
    setTlTitle('');
    setTlNote('');
    setTlWindowId('');
    setTimelineFormOpen(false);
  };

  const timelineEntries: WinterTimelineEntry[] = doc.timeline;

  return (
    <section className="winter-section" aria-label="Storm timeline">
      <div className="winter-section__head">
        <div>
          <h2 className="winter-section__title">Storm timeline</h2>
          <p className="winter-section__hint">Entries can link to a window, or stand on their own.</p>
        </div>
        <button type="button" className="winter-btn winter-btn--small winter-btn--primary-soft" onClick={() => setTimelineFormOpen(true)}>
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
              </li>
            );
          })}
        </ol>
      )}

      {timelineFormOpen ? (
        <form className="winter-form" onSubmit={submitTimeline} aria-label="New timeline entry">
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
            <button type="submit" className="winter-btn winter-btn--small winter-btn--primary">Add entry</button>
            <button type="button" className="winter-btn winter-btn--small" onClick={() => setTimelineFormOpen(false)}>Cancel</button>
          </div>
        </form>
      ) : null}
    </section>
  );
};

export default TimelinePanel;
