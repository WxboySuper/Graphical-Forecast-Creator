/** Windows rail tab: named time windows (period or event) and the storm timeline. */
import React, { useEffect, useRef, useState } from 'react';
import { Clock, Columns2, Link2, Minus, Plus } from 'lucide-react';
import { formatWindowTime } from '../winterModel';
import type { WinterForecastDoc, WinterTimelineEntry, WinterWindowType } from '../winterTypes';

export interface NewWindowInput {
  name: string;
  type: WinterWindowType;
  starts: string;
  ends: string;
}

export interface NewTimelineInput {
  time: string;
  title: string;
  note: string;
  windowId: string | null;
}

export interface WindowsPanelProps {
  doc: WinterForecastDoc;
  compareOpen: boolean;
  windowFormRequestKey: number;
  onToggleCompare: () => void;
  onSelectWindow: (id: string) => void;
  onAddWindow: (input: NewWindowInput) => void;
  onAddTimelineEntry: (input: NewTimelineInput) => void;
}

export const WindowsPanel: React.FC<WindowsPanelProps> = ({
  doc,
  compareOpen,
  windowFormRequestKey,
  onToggleCompare,
  onSelectWindow,
  onAddWindow,
  onAddTimelineEntry,
}) => {
  const [windowFormOpen, setWindowFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<WinterWindowType>('period');
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  const [timelineFormOpen, setTimelineFormOpen] = useState(false);
  const [tlTime, setTlTime] = useState('');
  const [tlTitle, setTlTitle] = useState('');
  const [tlNote, setTlNote] = useState('');
  const [tlWindowId, setTlWindowId] = useState('');
  const tlTimeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (windowFormRequestKey <= 0) return;
    setWindowFormOpen(true);
  }, [windowFormRequestKey]);

  useEffect(() => {
    if (windowFormOpen) nameRef.current?.focus();
  }, [windowFormOpen]);

  useEffect(() => {
    if (timelineFormOpen) tlTimeRef.current?.focus();
  }, [timelineFormOpen]);

  const submitWindow = (event: React.FormEvent): void => {
    event.preventDefault();
    onAddWindow({
      name: name.trim() || `Window ${doc.windows.length + 1}`,
      type,
      starts: starts.trim() || (type === 'event' ? 'Time TBD' : 'Start TBD'),
      ends: type === 'event' ? '' : (ends.trim() || 'End TBD'),
    });
    setName('');
    setType('period');
    setStarts('');
    setEnds('');
    setWindowFormOpen(false);
  };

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
    <div className="winter-rail__sections">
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
              onClick={onToggleCompare}
            >
              <Columns2 aria-hidden="true" />
              <span>{compareOpen ? 'Exit side by side' : 'Side by side'}</span>
            </button>
            <button type="button" className="winter-btn winter-btn--small winter-btn--primary-soft" onClick={() => setWindowFormOpen(true)}>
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

        {windowFormOpen ? (
          <form className="winter-form" onSubmit={submitWindow} aria-label="New time window">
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
            <div className="winter-form__actions">
              <button type="submit" className="winter-btn winter-btn--small winter-btn--primary">Create window</button>
              <button type="button" className="winter-btn winter-btn--small" onClick={() => setWindowFormOpen(false)}>Cancel</button>
            </div>
          </form>
        ) : null}
      </section>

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
    </div>
  );
};

export default WindowsPanel;
