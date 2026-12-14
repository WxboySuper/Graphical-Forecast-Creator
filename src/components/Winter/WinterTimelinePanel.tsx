/**
 * Storm timeline surface: entries the forecaster adds as the storm evolves.
 * Each entry can link to a time window or stay unlinked. Adding an entry
 * never requires a window, and linked entries jump back to their window.
 */
import React, { useState } from 'react';
import { Button } from '../ui/button';
import type { WinterTimelineEntry, WinterWindow } from './winterModel';
import { TimelineEntryItem } from './WinterTimelineEntry';

interface Props {
  entries: WinterTimelineEntry[];
  windows: WinterWindow[];
  onAdd: (time: string, text: string, windowId: string | null) => void;
  onSelectWindow: (id: string) => void;
}

/** Timeline entry form: time, entry text, and optional window link. */
function TimelineForm({ windows, onAdd }: {
  windows: WinterWindow[];
  onAdd: (time: string, text: string, windowId: string | null) => void;
}) {
  const [time, setTime] = useState('');
  const [text, setText] = useState('');
  const [windowId, setWindowId] = useState('');

  /** Adds one timeline entry from the form and clears it for the next. */
  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!time.trim() || !text.trim()) return;
    onAdd(time.trim(), text.trim(), windowId || null);
    setTime('');
    setText('');
    setWindowId('');
  };

  return (
    <form className="winter-timeline__form" onSubmit={handleSubmit}>
      <div className="winter-field">
        <label htmlFor="winter-timeline-time">When</label>
        <input
          id="winter-timeline-time"
          type="text"
          value={time}
          onChange={(event) => setTime(event.target.value)}
          placeholder="Sat 21:00"
          required
        />
      </div>
      <div className="winter-field winter-field--grow">
        <label htmlFor="winter-timeline-text">Entry</label>
        <input
          id="winter-timeline-text"
          type="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Band pivoting northwest of the lake"
          required
        />
      </div>
      <div className="winter-field">
        <label htmlFor="winter-timeline-window">Linked window</label>
        <select
          id="winter-timeline-window"
          value={windowId}
          onChange={(event) => setWindowId(event.target.value)}
        >
          <option value="">No window</option>
          {windows.map((win) => (
            <option key={win.id} value={win.id}>{win.name}</option>
          ))}
        </select>
      </div>
      <Button type="submit" size="sm">Add entry</Button>
    </form>
  );
}

/** Renders the storm timeline entries and the add entry form. */
export const WinterTimelinePanel: React.FC<Props> = ({ entries, windows, onAdd, onSelectWindow }) => {
  return (
    <div className="winter-timeline">
        <h2>Storm timeline</h2>
        <p className="winter-timeline__hint">
          Entries you add as the storm evolves. Link an entry to a window, or leave it unlinked.
        </p>
        {entries.length === 0 ? (
          <p className="winter-empty-note">No timeline entries yet. Add the first one below.</p>
        ) : (
          entries.map((entry) => (
            <TimelineEntryItem key={entry.id} entry={entry} windows={windows} onSelectWindow={onSelectWindow} />
          ))
        )}

      <TimelineForm windows={windows} onAdd={onAdd} />
    </div>
  );
};
