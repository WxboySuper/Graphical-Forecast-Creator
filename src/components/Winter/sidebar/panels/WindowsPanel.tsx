/** Forecast rail section: named time windows (period or event) and side-by-side compare entry. */
import React, { useEffect, useRef, useState } from 'react';
import { Clock, Columns2, Plus } from 'lucide-react';
import { formatWindowTime } from '../../core/winterModel';
import { isReversedWinterRange } from '../../core/winterFreeTextTime';
import type { WinterForecastDoc, WinterWindowType } from '../../core/winterTypes';

export interface NewWindowInput {
  name: string;
  type: WinterWindowType;
  starts: string;
  ends: string;
}

export interface WindowsPanelProps {
  doc: WinterForecastDoc;
  compareOpen: boolean;
  windowFormRequestKey: number;
  onToggleCompare: () => void;
  onSelectWindow: (id: string) => void;
  onAddWindow: (input: NewWindowInput) => void;
}

// @codescene(disable:"Complex Method", disable:"Large Method")
export const WindowsPanel: React.FC<WindowsPanelProps> = ({
  doc,
  compareOpen,
  windowFormRequestKey,
  onToggleCompare,
  onSelectWindow,
  onAddWindow,
}) => {
  const [windowFormOpen, setWindowFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<WinterWindowType>('period');
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('');
  const [formError, setFormError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (windowFormRequestKey <= 0) return;
    setWindowFormOpen(true);
  }, [windowFormRequestKey]);

  useEffect(() => {
    if (windowFormOpen) nameRef.current?.focus();
  }, [windowFormOpen]);

  const submitWindow = (event: React.FormEvent): void => {
    event.preventDefault();
    if (type === 'period' && isReversedWinterRange({ starts, ends })) {
      setFormError('This window ends before it starts. Check the Starts and Ends times.');
      return;
    }
    setFormError('');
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
          {formError && type === 'period' && isReversedWinterRange({ starts, ends }) ? <p className="winter-form__error" role="alert">{formError}</p> : null}
          <div className="winter-form__actions">
            <button type="submit" className="winter-btn winter-btn--small winter-btn--primary">Create window</button>
            <button type="button" className="winter-btn winter-btn--small" onClick={() => { setWindowFormOpen(false); setFormError(''); }}>Cancel</button>
          </div>
        </form>
      ) : null}
    </section>
  );
};

export default WindowsPanel;
