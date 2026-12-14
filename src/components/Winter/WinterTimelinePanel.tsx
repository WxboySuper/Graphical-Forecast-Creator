/**
 * Storm timeline surface: entries the forecaster adds as the storm evolves.
 * Each entry can link to a time window or stay unlinked. Adding an entry
 * never requires a window, and linked entries jump back to their window.
 */
import React, { useState } from 'react';
import { Button } from '../ui/button';
import type { WinterTimelineEntry, WinterWindow } from './winterModel';

interface Props {
  entries: WinterTimelineEntry[];
  windows: WinterWindow[];
  onAdd: (time: string, text: string, windowId: string | null) => void;
  onSelectWindow: (id: string) => void;
}

/** Renders one timeline entry with its optional window link. */
function TimelineEntryItem({ entry, windows, onSelectWindow }: {
  entry: WinterTimelineEntry;
  windows: WinterWindow[];
  onSelectWindow: (id: string) => void;
}) {
  const linked = entry.windowId ? windows.find((w) => w.id === entry.windowId) : undefined;
  return (
    <li className="winter-timeline__entry">
      <span className="winter-timeline__time">{entry.time}</span>
      <span className="winter-timeline__text">{entry.text}</span>
      {linked ? (
        <button type="button" className="winter-timeline__link" onClick={() => onSelectWindow(linked.id)}>
          Linked to {linked.name}
        </button>
      ) : (
        <span className="badge">Not linked to a window</span>
      )}
    </li>
  );
}

/** Renders the storm timeline entries and the add entry form. */
export const WinterTimelinePanel: React.FC<Props> = ({ entries, windows, onAdd, onSelectWindow }) => {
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
    <div className="winter-timeline">
      <section className="winter-timeline__entries" aria-label="Storm timeline entries">
        <h2>Storm timeline</h2>
        <p className="winter-timeline__hint">
          Entries you add as the storm evolves. Link an entry to a window, or leave it unlinked.
        </p>
        {entries.length === 0 ? (
          <p className="winter-empty-note">No timeline entries yet. Add the first one below.</p>
        ) : (
          <ol className="winter-timeline__list">
            {entries.map((entry) => (
              <TimelineEntryItem key={entry.id} entry={entry} windows={windows} onSelectWindow={onSelectWindow} />
            ))}
          </ol>
        )}
      </section>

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
    </div>
  );
};
