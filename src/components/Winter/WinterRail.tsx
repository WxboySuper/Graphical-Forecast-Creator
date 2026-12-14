/**
 * Winter left rail: follows GFC's Mesoscale rail pattern with three segmented
 * tabs (Forecast, Timeline, Discuss) plus a compact file/export footer.
 */
import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Columns2,
  Download,
  Eye,
  EyeOff,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { getWinterUnitSuffix } from './winterPersistence';
import type {
  WinterCategory,
  WinterForecastState,
  WinterLayer,
  WinterLayerMode,
  WinterLayerType,
  WinterRailTab,
  WinterUnits,
  WinterWindow,
  WinterWindowKind,
} from './winterTypes';

export interface WinterRailProps {
  tab: WinterRailTab;
  onTabChange: (tab: WinterRailTab) => void;
  state: WinterForecastState;
  activeWindow: WinterWindow | null;
  activeLayer: WinterLayer | null;
  compareMode: boolean;
  autosaveLabel: string;
  onToggleCompare: () => void;
  onSelectWindow: (windowId: string) => void;
  onAddWindow: (name: string, kind: WinterWindowKind, span: string) => void;
  onDeleteWindow: (windowId: string) => void;
  onSelectLayer: (layerId: string) => void;
  onToggleLayerVisibility: (layerId: string) => void;
  onMoveLayer: (layerId: string, direction: -1 | 1) => void;
  onAddLayer: (name: string, type: WinterLayerType, mode: WinterLayerMode) => void;
  onDeleteLayer: (layerId: string) => void;
  onSelectCategory: (categoryId: string) => void;
  onUpdateCategory: (categoryId: string, patch: Partial<WinterCategory>) => void;
  onAddCategory: () => void;
  onDeleteCategory: (categoryId: string) => void;
  onAddTimelineEntry: (time: string, windowId: string | null, note: string) => void;
  onDeleteTimelineEntry: (entryId: string) => void;
  onChangeDiscussion: (discussion: string) => void;
  onChangeUnits: (units: WinterUnits) => void;
  onOpenSaveModal: () => void;
  onOpenExportModal: () => void;
}

const RAIL_TABS: Array<{ id: WinterRailTab; label: string }> = [
  { id: 'forecast', label: 'Forecast' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'discuss', label: 'Discuss' },
];

export const WinterRail: React.FC<WinterRailProps> = ({
  tab,
  onTabChange,
  state,
  activeWindow,
  activeLayer,
  compareMode,
  autosaveLabel,
  onToggleCompare,
  onSelectWindow,
  onAddWindow,
  onDeleteWindow,
  onSelectLayer,
  onToggleLayerVisibility,
  onMoveLayer,
  onAddLayer,
  onDeleteLayer,
  onSelectCategory,
  onUpdateCategory,
  onAddCategory,
  onDeleteCategory,
  onAddTimelineEntry,
  onDeleteTimelineEntry,
  onChangeDiscussion,
  onChangeUnits,
  onOpenSaveModal,
  onOpenExportModal,
}) => {
  const [showAddWindow, setShowAddWindow] = useState(false);
  const [winName, setWinName] = useState('');
  const [winKind, setWinKind] = useState<WinterWindowKind>('period');
  const [winSpan, setWinSpan] = useState('');

  const [showAddLayer, setShowAddLayer] = useState(false);
  const [layerName, setLayerName] = useState('');
  const [layerType, setLayerType] = useState<WinterLayerType>('snow');
  const [layerMode, setLayerMode] = useState<WinterLayerMode>('categorical');

  const [tlTime, setTlTime] = useState('');
  const [tlWindowId, setTlWindowId] = useState('');
  const [tlNote, setTlNote] = useState('');

  const unitSuffix = getWinterUnitSuffix(activeLayer, state.units);
  const windowById = new Map(state.windows.map((win) => [win.id, win]));
  const wordCount = state.discussion.trim() ? state.discussion.trim().split(/\s+/).length : 0;

  const submitWindow = (event: React.FormEvent): void => {
    event.preventDefault();
    onAddWindow(
      winName.trim() || `Window ${state.windows.length + 1}`,
      winKind,
      winSpan.trim() || 'Custom span',
    );
    setWinName('');
    setWinSpan('');
    setShowAddWindow(false);
  };

  const submitLayer = (event: React.FormEvent): void => {
    event.preventDefault();
    onAddLayer(
      layerName.trim() || `${layerType === 'ice' ? 'Ice' : 'Snow'} (${layerMode})`,
      layerType,
      layerMode,
    );
    setLayerName('');
    setShowAddLayer(false);
  };

  const submitTimeline = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!tlTime.trim() || !tlNote.trim()) return;
    onAddTimelineEntry(tlTime.trim(), tlWindowId || null, tlNote.trim());
    setTlTime('');
    setTlNote('');
  };

  const appendDiscussion = (snippet: string): void => {
    const prefix = state.discussion && !state.discussion.endsWith('\n') ? '\n\n' : '';
    onChangeDiscussion(`${state.discussion}${prefix}${snippet}`);
  };

  return (
    <aside id="winter-rail" className="winter-rail" aria-label="Winter workspace tools">
      <div className="winter-rail__scroll">
        <div className="winter-segments winter-rail__tabs" role="group" aria-label="Winter workspace sections">
          {RAIL_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="winter-segment"
              aria-pressed={tab === item.id}
              onClick={() => onTabChange(item.id)}
            >
              {item.label}
              {item.id === 'timeline' && state.timeline.length > 0 ? ` (${state.timeline.length})` : ''}
            </button>
          ))}
        </div>

        {tab === 'forecast' ? (
          <>
            {/* Time Windows */}
            <section className="winter-section" aria-label="Time windows">
              <div className="winter-section__head">
                <h2 className="winter-section__title">Time windows</h2>
                <div className="winter-section__actions">
                  <button
                    type="button"
                    className="winter-mini-btn"
                    aria-pressed={compareMode}
                    disabled={state.windows.length === 0}
                    onClick={onToggleCompare}
                    title="Compare windows side by side"
                  >
                    <Columns2 aria-hidden="true" />
                    <span>Compare</span>
                  </button>
                  <button
                    type="button"
                    className="winter-mini-btn"
                    onClick={() => setShowAddWindow((prev) => !prev)}
                  >
                    <Plus aria-hidden="true" />
                    <span>Window</span>
                  </button>
                </div>
              </div>

              {showAddWindow ? (
                <form className="winter-inline-form" onSubmit={submitWindow}>
                  <label className="winter-field">
                    <span>Window name</span>
                    <input
                      type="text"
                      value={winName}
                      placeholder="e.g. Coastal Deformation Band"
                      onChange={(e) => setWinName(e.target.value)}
                    />
                  </label>
                  <div className="winter-inline-form__row">
                    <label className="winter-field">
                      <span>Kind</span>
                      <select value={winKind} onChange={(e) => setWinKind(e.target.value as WinterWindowKind)}>
                        <option value="period">Period</option>
                        <option value="event">Event</option>
                      </select>
                    </label>
                    <label className="winter-field">
                      <span>Time span</span>
                      <input
                        type="text"
                        value={winSpan}
                        placeholder="Sat 00Z – 15Z"
                        onChange={(e) => setWinSpan(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="winter-inline-form__foot">
                    <button type="button" className="winter-btn" onClick={() => setShowAddWindow(false)}>Cancel</button>
                    <button type="submit" className="winter-btn is-primary">Add window</button>
                  </div>
                </form>
              ) : null}

              {state.windows.length === 0 ? (
                <p className="winter-empty">No time windows yet. Overlaps and gaps are allowed.</p>
              ) : (
                <ul className="winter-list" aria-label="Forecast windows">
                  {state.windows.map((win) => {
                    const selected = win.id === activeWindow?.id;
                    return (
                      <li key={win.id} className={`winter-window-row${selected ? ' is-selected' : ''}`}>
                        <button
                          type="button"
                          className="winter-window-row__pick"
                          aria-pressed={selected}
                          onClick={() => onSelectWindow(win.id)}
                        >
                          <span className="winter-window-row__top">
                            <strong>{win.name}</strong>
                            <span className="winter-badge">{win.kind}</span>
                          </span>
                          <span className="winter-window-row__span">{win.span}</span>
                        </button>
                        <button
                          type="button"
                          className="winter-icon"
                          aria-label={`Delete window ${win.name}`}
                          title="Delete window"
                          onClick={() => onDeleteWindow(win.id)}
                        >
                          <Trash2 aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Layers */}
            <section className="winter-section" aria-label="Forecast layers">
              <div className="winter-section__head">
                <h2 className="winter-section__title">Layers</h2>
                <button
                  type="button"
                  className="winter-mini-btn"
                  disabled={!activeWindow}
                  onClick={() => setShowAddLayer((prev) => !prev)}
                >
                  <Plus aria-hidden="true" />
                  <span>Layer</span>
                </button>
              </div>

              {showAddLayer ? (
                <form className="winter-inline-form" onSubmit={submitLayer}>
                  <label className="winter-field">
                    <span>Layer name</span>
                    <input
                      type="text"
                      value={layerName}
                      placeholder="e.g. Freezing Rain Accretion"
                      onChange={(e) => setLayerName(e.target.value)}
                    />
                  </label>
                  <div className="winter-inline-form__row">
                    <label className="winter-field">
                      <span>Type</span>
                      <select value={layerType} onChange={(e) => setLayerType(e.target.value as WinterLayerType)}>
                        <option value="snow">Snow</option>
                        <option value="ice">Ice</option>
                      </select>
                    </label>
                    <label className="winter-field">
                      <span>Mode</span>
                      <select value={layerMode} onChange={(e) => setLayerMode(e.target.value as WinterLayerMode)}>
                        <option value="categorical">Categorical</option>
                        <option value="probabilistic">Probabilistic</option>
                      </select>
                    </label>
                  </div>
                  <div className="winter-inline-form__foot">
                    <button type="button" className="winter-btn" onClick={() => setShowAddLayer(false)}>Cancel</button>
                    <button type="submit" className="winter-btn is-primary">Create layer</button>
                  </div>
                </form>
              ) : null}

              {!activeWindow || activeWindow.layers.length === 0 ? (
                <p className="winter-empty">No layers in this window yet.</p>
              ) : (
                <ol className="winter-list" aria-label="Layers, top first">
                  {activeWindow.layers.map((layer, index) => {
                    const selected = layer.id === activeLayer?.id;
                    return (
                      <li
                        key={layer.id}
                        className={`winter-layer${selected ? ' is-selected' : ''}${layer.visible ? '' : ' is-hidden'}`}
                      >
                        <button
                          type="button"
                          className="winter-layer__pick"
                          aria-pressed={selected}
                          onClick={() => onSelectLayer(layer.id)}
                        >
                          <span className="winter-layer__name">{layer.name}</span>
                          <span className="winter-layer__badges">
                            <span className={`winter-badge winter-badge--${layer.type}`}>{layer.type}</span>
                            <span className="winter-badge">{layer.mode}</span>
                            <span className="winter-badge">{layer.polygons.length} poly</span>
                          </span>
                        </button>
                        <div className="winter-layer__tools">
                          <button
                            type="button"
                            className="winter-icon"
                            aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                            title={layer.visible ? 'Hide layer' : 'Show layer'}
                            onClick={() => onToggleLayerVisibility(layer.id)}
                          >
                            {layer.visible ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                          </button>
                          <button
                            type="button"
                            className="winter-icon"
                            aria-label={`Move ${layer.name} up`}
                            disabled={index === 0}
                            onClick={() => onMoveLayer(layer.id, -1)}
                          >
                            <ArrowUp aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="winter-icon"
                            aria-label={`Move ${layer.name} down`}
                            disabled={index === activeWindow.layers.length - 1}
                            onClick={() => onMoveLayer(layer.id, 1)}
                          >
                            <ArrowDown aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="winter-icon"
                            aria-label={`Delete ${layer.name}`}
                            onClick={() => onDeleteLayer(layer.id)}
                          >
                            <Trash2 aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            {/* Custom Categories */}
            <section className="winter-section" aria-label="Custom categories">
              <div className="winter-section__head">
                <h2 className="winter-section__title">Categories</h2>
                <button
                  type="button"
                  className="winter-mini-btn"
                  disabled={!activeLayer}
                  onClick={onAddCategory}
                >
                  <Plus aria-hidden="true" />
                  <span>Category</span>
                </button>
              </div>
              <p className="winter-notice">Overlaps and gaps are allowed. Pick one to draw.</p>

              {!activeLayer ? (
                <p className="winter-empty">Select a layer to edit categories.</p>
              ) : (
                <ul className="winter-list">
                  {activeLayer.categories.map((cat) => {
                    const isDrawing = cat.id === activeLayer.activeCategoryId;
                    return (
                      <li key={cat.id} className={`winter-category${isDrawing ? ' is-active' : ''}`}>
                        <div className="winter-category__top">
                          <label className="winter-category__swatch" style={{ backgroundColor: cat.color }} title="Category color">
                            <input
                              type="color"
                              value={cat.color}
                              aria-label={`Color for ${cat.label}`}
                              onChange={(e) => onUpdateCategory(cat.id, { color: e.target.value })}
                            />
                          </label>
                          <input
                            type="text"
                            className="winter-category__label"
                            value={cat.label}
                            aria-label="Category label"
                            onChange={(e) => onUpdateCategory(cat.id, { label: e.target.value })}
                          />
                          <button
                            type="button"
                            className={`winter-brush${isDrawing ? ' is-active' : ''}`}
                            aria-pressed={isDrawing}
                            onClick={() => onSelectCategory(cat.id)}
                          >
                            {isDrawing ? 'Drawing' : 'Use'}
                          </button>
                          <button
                            type="button"
                            className="winter-icon"
                            aria-label={`Delete category ${cat.label}`}
                            onClick={() => onDeleteCategory(cat.id)}
                          >
                            <Trash2 aria-hidden="true" />
                          </button>
                        </div>
                        <div className="winter-category__range">
                          <input
                            type="text"
                            value={cat.min}
                            aria-label={`${cat.label} minimum`}
                            placeholder="min"
                            onChange={(e) => onUpdateCategory(cat.id, { min: e.target.value })}
                          />
                          <span>to</span>
                          <input
                            type="text"
                            value={cat.max}
                            aria-label={`${cat.label} maximum`}
                            placeholder="max"
                            onChange={(e) => onUpdateCategory(cat.id, { max: e.target.value })}
                          />
                          <span>{unitSuffix}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        ) : null}

        {tab === 'timeline' ? (
          <section className="winter-section" aria-label="Storm timeline">
            <h2 className="winter-section__title">Storm timeline</h2>
            <form className="winter-inline-form" onSubmit={submitTimeline}>
              <div className="winter-inline-form__row">
                <label className="winter-field">
                  <span>Time / phase</span>
                  <input
                    type="text"
                    value={tlTime}
                    placeholder="Sat 12Z"
                    required
                    onChange={(e) => setTlTime(e.target.value)}
                  />
                </label>
                <label className="winter-field">
                  <span>Window (optional)</span>
                  <select value={tlWindowId} onChange={(e) => setTlWindowId(e.target.value)}>
                    <option value="">Storm-wide</option>
                    {state.windows.map((win) => (
                      <option key={win.id} value={win.id}>{win.name}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="winter-field">
                <span>Evolution note</span>
                <input
                  type="text"
                  value={tlNote}
                  placeholder="Describe transition, banding, or trend..."
                  required
                  onChange={(e) => setTlNote(e.target.value)}
                />
              </label>
              <div className="winter-inline-form__foot">
                <button type="submit" className="winter-btn is-primary">Add entry</button>
              </div>
            </form>

            {state.timeline.length === 0 ? (
              <p className="winter-empty">No timeline entries yet.</p>
            ) : (
              <ol className="winter-timeline">
                {state.timeline.map((entry) => {
                  const linked = entry.windowId ? windowById.get(entry.windowId) : undefined;
                  return (
                    <li key={entry.id} className="winter-timeline__item">
                      <div className="winter-timeline__head">
                        <span className="winter-timeline__time">{entry.time}</span>
                        <div className="winter-timeline__actions">
                          {linked ? (
                            <button
                              type="button"
                              className="winter-timeline__link"
                              onClick={() => {
                                onSelectWindow(linked.id);
                                onTabChange('forecast');
                              }}
                              title={`Switch to ${linked.name}`}
                            >
                              {linked.name}
                            </button>
                          ) : (
                            <span className="winter-timeline__tag">Storm-wide</span>
                          )}
                          <button
                            type="button"
                            className="winter-icon"
                            aria-label={`Delete timeline entry ${entry.time}`}
                            onClick={() => onDeleteTimelineEntry(entry.id)}
                          >
                            <Trash2 aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <p className="winter-timeline__note">{entry.note}</p>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        ) : null}

        {tab === 'discuss' ? (
          <>
            <section className="winter-section" aria-label="Winter discussion">
              <h2 className="winter-section__title">Winter discussion</h2>
              <div className="winter-chips">
                <button type="button" className="winter-mini-btn" onClick={() => appendDiscussion('## Synopsis\n')}>
                  + Synopsis
                </button>
                <button type="button" className="winter-mini-btn" onClick={() => appendDiscussion('## P-Type & Ratios\n')}>
                  + P-Type
                </button>
                {activeWindow ? (
                  <button
                    type="button"
                    className="winter-mini-btn"
                    onClick={() => appendDiscussion(`[${activeWindow.name} · ${activeWindow.span}] `)}
                  >
                    + Active window
                  </button>
                ) : null}
              </div>

              <label className="winter-field">
                <span>Inline reasoning</span>
                <textarea
                  className="winter-discussion"
                  rows={11}
                  value={state.discussion}
                  placeholder="Write snow ratios, banding, warm-nose transitions, or bust scenarios..."
                  onChange={(e) => onChangeDiscussion(e.target.value)}
                />
              </label>
              <p className="winter-discussion__count">{wordCount} words · saved locally</p>
            </section>

            <section className="winter-section" aria-label="Units setting">
              <h2 className="winter-section__title">Units setting</h2>
              <div className="winter-segments" role="group" aria-label="Measurement units">
                <button
                  type="button"
                  className="winter-segment"
                  aria-pressed={state.units === 'us'}
                  onClick={() => onChangeUnits('us')}
                >
                  Inches (in)
                </button>
                <button
                  type="button"
                  className="winter-segment"
                  aria-pressed={state.units === 'metric'}
                  onClick={() => onChangeUnits('metric')}
                >
                  Metric (cm / mm)
                </button>
              </div>
            </section>
          </>
        ) : null}
      </div>

      <footer className="winter-rail__footer">
        <span className="winter-autosave" title="On-device local autosave">
          <span className="winter-autosave__dot" aria-hidden="true" />
          <span>{autosaveLabel}</span>
        </span>
        <div className="winter-rail__footer-actions">
          <button type="button" className="winter-btn" onClick={onOpenSaveModal}>
            <Save aria-hidden="true" />
            <span>Save / JSON</span>
          </button>
          <button type="button" className="winter-btn is-primary" onClick={onOpenExportModal}>
            <Download aria-hidden="true" />
            <span>Export</span>
          </button>
        </div>
      </footer>
    </aside>
  );
};
