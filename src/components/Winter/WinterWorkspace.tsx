import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FC, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Cloud, Download, FileUp, PanelLeftClose, PanelLeftOpen, Plus, Snowflake, Undo2, Redo2 } from 'lucide-react';
import html2canvas from 'html2canvas';
import type { Polygon } from 'geojson';
import { trackEvent } from '../../lib/telemetry/events';
import { WinterMap, type WinterDrawMode, type WinterShape } from './WinterMap';
import '../Mesoscale/Mesoscale.css';
import './WinterWorkspace.css';

type WindowKind = 'period' | 'event';
type LayerKind = 'snow' | 'ice';
type LayerStyle = 'probabilistic' | 'categorical';
type PanelTab = 'windows' | 'layers' | 'categories' | 'timeline' | 'discussion' | 'settings';
interface WinterWindow { id: string; name: string; kind: WindowKind; start: string; end: string; }
interface WinterValue { id: string; label: string; color: string; range: string; }
interface WinterLayer { id: string; name: string; kind: LayerKind; style: LayerStyle; visible: boolean; values: WinterValue[]; activeValueId: string | null; }
interface WinterTimelineEntry { id: string; at: string; note: string; windowId: string | null; }
interface WinterForecast { id: string; name: string; windows: WinterWindow[]; selectedWindowId: string | null; layers: WinterLayer[]; selectedLayerId: string | null; shapes: WinterShape[]; timeline: WinterTimelineEntry[]; discussion: string; }
interface WinterSession { forecasts: WinterForecast[]; selectedForecastId: string | null; units: 'inches' | 'centimeters'; }
interface ShapeHistory { forecastId: string; before: WinterShape[]; after: WinterShape[]; }
const STORAGE_KEY = 'gfc-winter-session-v1';
const COLORS = ['#3273c7', '#4c8c91', '#8564b2', '#cd793e', '#39805d', '#bd5c70', '#6c84a2'];
const EMPTY_SESSION: WinterSession = { forecasts: [], selectedForecastId: null, units: 'inches' };
/** Creates a unique identifier for a locally stored forecast object. */
const makeId = (): string => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
/** Makes a JSON-safe copy for polygon edit history. */
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
/** Creates a blank time window with a numbered default name. */
const makeWindow = (index: number): WinterWindow => ({ id: makeId(), name: `Window ${index + 1}`, kind: 'period', start: '', end: '' });
/** Creates a blank forecast with no windows, layers, or map shapes. */
const makeForecast = (number: number): WinterForecast => ({ id: makeId(), name: `Forecast ${number}`, windows: [], selectedWindowId: null, layers: [], selectedLayerId: null, shapes: [], timeline: [], discussion: '' });
/** Checks that a decoded JSON value is a plain object. */
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
/** Checks the required shape of one forecast before accepting an import. */
const isWinterForecast = (value: unknown): value is WinterForecast => {
  if (!isObject(value)) return false;
  return typeof value.id === 'string' && typeof value.name === 'string' &&
    Array.isArray(value.windows) && Array.isArray(value.layers) &&
    Array.isArray(value.shapes) && Array.isArray(value.timeline);
};
/** Checks every forecast in an imported session. */
const isWinterForecastList = (value: unknown): value is WinterForecast[] => Array.isArray(value) && value.every(isWinterForecast);
/** Validates the top-level session fields used by Winter storage and import. */
const isWinterSession = (value: unknown): value is WinterSession => {
  if (!isObject(value)) return false;
  const validUnits = value.units === 'inches' || value.units === 'centimeters';
  return validUnits && isWinterForecastList(value.forecasts) &&
    (typeof value.selectedForecastId === 'string' || value.selectedForecastId === null);
};
/** Loads a valid Winter session from local storage or returns the blank state. */
const readSession = (): WinterSession => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_SESSION;
    const parsed: unknown = JSON.parse(raw);
    if (!isWinterSession(parsed)) return EMPTY_SESSION;
    return { ...parsed, selectedForecastId: parsed.forecasts.some((item) => item.id === parsed.selectedForecastId) ? parsed.selectedForecastId : parsed.forecasts[0]?.id ?? null };
  } catch { return EMPTY_SESSION; }
};
/** Starts a browser download from a generated blob. */
const downloadBlob = (filename: string, blob: Blob): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
/** Formats a local date-time value for the forecast window list. */
const formatDate = (value: string): string => {
  if (!value) return 'Time not set';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
};

interface WinterLayerCardProps {
  layer: WinterLayer;
  index: number;
  layerCount: number;
  selected: boolean;
  onSelect: () => void;
  onChange: (change: Partial<WinterLayer>) => void;
  onMove: (offset: number) => void;
  onRemove: () => void;
}

/** Edits one map layer and exposes its visibility and order controls. */
const WinterLayerCard: FC<WinterLayerCardProps> = ({ layer, index, layerCount, selected, onSelect, onChange, onMove, onRemove }) => (
  <article className={`winter-layer-card ${selected ? 'selected' : ''}`}>
    <div className="winter-layer-head">
      <input type="checkbox" aria-label={`Show ${layer.name}`} checked={layer.visible} onChange={event => onChange({ visible: event.target.checked })} />
      <button type="button" className="winter-card-select" onClick={onSelect}>{layer.name}</button>
      <button type="button" aria-label={`Move ${layer.name} up`} disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp size={15} /></button>
      <button type="button" aria-label={`Move ${layer.name} down`} disabled={index === layerCount - 1} onClick={() => onMove(1)}><ArrowDown size={15} /></button>
    </div>
    <label>Layer name<input value={layer.name} onChange={event => onChange({ name: event.target.value })} /></label>
    <div className="winter-form-row">
      <label>Type<select value={layer.kind} onChange={event => onChange({ kind: event.target.value as LayerKind })}><option value="snow">Snow</option><option value="ice">Ice</option></select></label>
      <label>Style<select value={layer.style} onChange={event => onChange({ style: event.target.value as LayerStyle })}><option value="categorical">Categorical</option><option value="probabilistic">Probabilistic</option></select></label>
    </div>
    <button type="button" className="winter-text-button" onClick={onRemove}>Remove layer</button>
  </article>
);

interface WinterForecastRailProps {
  forecasts: WinterForecast[];
  selectedForecastId: string | null;
  onNewForecast: () => void;
  onCollapse: () => void;
  onSelectForecast: (id: string) => void;
  children: ReactNode;
}

/** Supplies the forecast list, workspace tools, and panel controls. */
const WinterForecastRail: FC<WinterForecastRailProps> = ({ forecasts, selectedForecastId, onNewForecast, onCollapse, onSelectForecast, children }) => (
  <aside className="winter-rail">
    <div className="winter-rail-head"><strong>Forecast</strong><div className="winter-rail-head-actions"><button type="button" aria-label="New forecast" title="New forecast" onClick={onNewForecast}><Plus size={16} /></button><button type="button" aria-label="Collapse panel" onClick={onCollapse}><PanelLeftClose size={17} /></button></div></div>
    {forecasts.length > 0 && <div className="winter-forecast-list" aria-label="Forecasts">{forecasts.map(forecast => <button type="button" key={forecast.id} className={forecast.id === selectedForecastId ? 'selected' : ''} onClick={() => onSelectForecast(forecast.id)}>{forecast.name}<small>{forecast.windows.length} windows · {forecast.shapes.length} areas</small></button>)}</div>}
    {children}
  </aside>
);

/** Renders Winter forecast planning, map editing, and local session controls. */
export const WinterWorkspace: FC = () => {
  const [session, setSession] = useState<WinterSession>(readSession);
  const [tab, setTab] = useState<PanelTab>('windows');
  const [mode, setMode] = useState<WinterDrawMode>('pan');
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [railOpen, setRailOpen] = useState(true);
  const [history, setHistory] = useState<ShapeHistory[]>([]);
  const [future, setFuture] = useState<ShapeHistory[]>([]);
  const [saveState, setSaveState] = useState('Saved locally');
  const fileRef = useRef<HTMLInputElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const active = session.forecasts.find(item => item.id === session.selectedForecastId) ?? null;
  const activeWindow = active?.windows.find(item => item.id === active.selectedWindowId) ?? null;
  const activeLayer = active?.layers.find(item => item.id === active.selectedLayerId) ?? null;
  const activeValue = activeLayer?.values.find(item => item.id === activeLayer.activeValueId) ?? null;
  const visibleMaps = compare ? session.forecasts : active ? [active] : [];

  useEffect(() => {
    trackEvent('winter_workspace_opened', 'winter');
  }, []);
  useEffect(() => {
    setSaveState('Saving…');
    const timer = window.setTimeout(() => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(session)); setSaveState('Saved locally'); }
      catch { setSaveState('Local storage is full'); }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [session]);

  const updateForecast = useCallback((id: string, change: (item: WinterForecast) => WinterForecast) => {
    setSession(current => ({ ...current, forecasts: current.forecasts.map(item => item.id === id ? change(item) : item) }));
  }, []);
  /** Applies a state change to the currently selected forecast. */
  const updateActive = (change: (item: WinterForecast) => WinterForecast): void => {
    if (active) updateForecast(active.id, change);
  };
  /** Selects the forecast used by the panel and map drawing tools. */
  const selectForecast = (id: string): void => setSession(current => ({ ...current, selectedForecastId: id }));
  /** Adds a new forecast, with optional example values for first-time exploration. */
  const createForecast = (sample = false): void => {
    const forecast = makeForecast(session.forecasts.length + 1);
    if (sample) {
      forecast.name = 'Lake effect setup';
      const window = { ...makeWindow(0), name: 'Friday evening', kind: 'event' as const };
      const layer: WinterLayer = { id: makeId(), name: 'Snowfall', kind: 'snow', style: 'categorical', visible: true, activeValueId: null, values: [
        { id: makeId(), label: '4–8 in', color: '#5687bf', range: '4 to 8 in' },
        { id: makeId(), label: '8–12 in', color: '#7859a8', range: '8 to 12 in' },
        { id: makeId(), label: '12+ in', color: '#bf5377', range: '12+ in' },
      ] };
      forecast.windows = [window]; forecast.selectedWindowId = window.id;
      forecast.layers = [layer]; forecast.selectedLayerId = layer.id; layer.activeValueId = layer.values[0].id;
      forecast.timeline = [{ id: makeId(), at: '', note: 'Snow band may pivot south during the evening.', windowId: window.id }];
    }
    setSession(current => ({ ...current, forecasts: [...current.forecasts, forecast], selectedForecastId: forecast.id }));
  };
  /** Adds a period window to the active forecast and selects it. */
  const addWindow = (): void => updateActive(item => {
    const window = makeWindow(item.windows.length); return { ...item, windows: [...item.windows, window], selectedWindowId: window.id };
  });
  /** Adds a snow or ice layer to the active forecast. */
  const addLayer = (kind: LayerKind = 'snow'): void => updateActive(item => {
    const layer: WinterLayer = { id: makeId(), name: kind === 'snow' ? 'Snowfall' : 'Ice accretion', kind, style: 'categorical', visible: true, values: [], activeValueId: null };
    return { ...item, layers: [...item.layers, layer], selectedLayerId: layer.id };
  });
  /** Adds a category or threshold to the selected layer. */
  const addValue = (): void => updateActive(item => ({ ...item, layers: item.layers.map(layer => {
    if (layer.id !== item.selectedLayerId) return layer;
    const value = { id: makeId(), label: `Category ${layer.values.length + 1}`, color: COLORS[layer.values.length % COLORS.length], range: '' };
    return { ...layer, values: [...layer.values, value], activeValueId: value.id };
  }) }));
  /** Adds a polygon change to undo history and stores the new shape list. */
  const recordShapes = (next: WinterShape[]): void => {
    if (!active) return;
    setHistory(current => [...current, { forecastId: active.id, before: clone(active.shapes), after: clone(next) }]);
    setFuture([]);
    updateForecast(active.id, item => ({ ...item, shapes: next }));
  };
  /** Builds a polygon from the current selected forecast, layer, value, and window. */
  const makeShape = (geometry: Polygon): { forecast: WinterForecast; shape: WinterShape } | null => {
    if (!active) return null;
    if (!activeLayer) return null;
    if (!activeValue) return null;
    if (!activeWindow) return null;
    return {
      forecast: active,
      shape: { id: makeId(), name: `Area ${active.shapes.length + 1}`, geometry, layerId: activeLayer.id, windowId: activeWindow.id, valueId: activeValue.id },
    };
  };
  /** Assigns a completed polygon to the selected Winter categories. */
  const addShape = (geometry: Polygon): void => {
    const result = makeShape(geometry);
    if (!result) return;
    recordShapes([...result.forecast.shapes, result.shape]);
    setSelectedShapeId(result.shape.id);
    setMode('select');
  };
  /** Saves a vertex edit to the active forecast and its undo history. */
  const modifyShape = (id: string, geometry: Polygon): void => {
    if (!active) return;
    recordShapes(active.shapes.map(shape => shape.id === id ? { ...shape, geometry } : shape));
  };
  /** Restores the last polygon change. */
  const undo = (): void => {
    const previous = history.at(-1); if (!previous) return;
    updateForecast(previous.forecastId, item => ({ ...item, shapes: previous.before }));
    setHistory(current => current.slice(0, -1)); setFuture(current => [...current, previous]);
  };
  /** Reapplies the most recently undone polygon change. */
  const redo = (): void => {
    const next = future.at(-1); if (!next) return;
    updateForecast(next.forecastId, item => ({ ...item, shapes: next.after }));
    setFuture(current => current.slice(0, -1)); setHistory(current => [...current, next]);
  };

  /** Downloads the current local session as JSON. */
  const exportJson = (): void => downloadBlob(`${(active?.name ?? 'winter-forecast').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`, new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' }));
  /** Validates and loads a user-selected JSON session file. */
  const importJson = (event: ChangeEvent<HTMLInputElement>): void => {
    const input = event.currentTarget; const file = input.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed: unknown = JSON.parse(String(reader.result));
        if (!isWinterSession(parsed)) throw new Error('Invalid Winter session');
        setSession({ ...parsed, selectedForecastId: parsed.forecasts[0]?.id ?? null }); setSaveState('Imported');
      } catch { setSaveState('That file is not a Winter export'); }
      input.value = '';
    };
    reader.readAsText(file);
  };
  /** Downloads a PNG of the active map and its user-defined legend. */
  const exportMap = async (): Promise<void> => {
    const element = mapRef.current; if (!element) return;
    try {
      const canvas = await html2canvas(element, { useCORS: true, backgroundColor: null, ignoreElements: node => node instanceof HTMLElement && node.dataset.exportIgnore === 'true' });
      const link = document.createElement('a'); link.download = `${(active?.name ?? 'winter-map').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`; link.href = canvas.toDataURL('image/png'); link.click();
    } catch { setSaveState('Map image export failed'); }
  };
  /** Reorders a layer by one position. */
  const moveLayer = (id: string, offset: number): void => updateActive(item => {
    const index = item.layers.findIndex(layer => layer.id === id); const target = index + offset;
    if (target < 0 || target >= item.layers.length) return item;
    const layers = [...item.layers]; [layers[index], layers[target]] = [layers[target], layers[index]]; return { ...item, layers };
  });
  /** Deletes a forecast and selects another one if needed. */
  const deleteForecast = (id: string): void => setSession(current => {
    const forecasts = current.forecasts.filter(item => item.id !== id);
    return { ...current, forecasts, selectedForecastId: current.selectedForecastId === id ? forecasts[0]?.id ?? null : current.selectedForecastId };
  });

  const panelContent = (() => {
    switch (tab) {
      case 'windows': return <>
        <div className="winter-panel-title"><div><h2>Time windows</h2><p>Periods and events can overlap or leave gaps.</p></div><button type="button" aria-label="Add time window" onClick={addWindow}><Plus size={17} /></button></div>
        {active?.windows.map(window => <article key={window.id} className={`winter-window-card ${window.id === activeWindow?.id ? 'selected' : ''}`}>
          <button type="button" className="winter-card-select" onClick={() => updateActive(item => ({ ...item, selectedWindowId: window.id }))}><strong>{window.name || 'Untitled window'}</strong><small>{formatDate(window.start)} · {formatDate(window.end)}</small></button>
          <label>Window name<input value={window.name} onChange={event => updateActive(item => ({ ...item, windows: item.windows.map(value => value.id === window.id ? { ...value, name: event.target.value } : value) }))} /></label>
          <label>Type<select value={window.kind} onChange={event => updateActive(item => ({ ...item, windows: item.windows.map(value => value.id === window.id ? { ...value, kind: event.target.value as WindowKind } : value) }))}><option value="period">Period</option><option value="event">Event</option></select></label>
          <label>Start<input type="datetime-local" value={window.start} onChange={event => updateActive(item => ({ ...item, windows: item.windows.map(value => value.id === window.id ? { ...value, start: event.target.value } : value) }))} /></label>
          <label>End<input type="datetime-local" value={window.end} onChange={event => updateActive(item => ({ ...item, windows: item.windows.map(value => value.id === window.id ? { ...value, end: event.target.value } : value) }))} /></label>
          <button type="button" className="winter-text-button" onClick={() => updateActive(item => ({ ...item, windows: item.windows.filter(value => value.id !== window.id), selectedWindowId: item.selectedWindowId === window.id ? item.windows.find(value => value.id !== window.id)?.id ?? null : item.selectedWindowId }))}>Remove window</button>
        </article>)}
        {active?.windows.length === 0 && <p className="winter-hint">Add a window to choose when mapped areas apply.</p>}
      </>;
      case 'layers': return <>
        <div className="winter-panel-title"><div><h2>Map layers</h2><p>Layer order controls the legend.</p></div><button type="button" aria-label="Add snow layer" onClick={() => addLayer('snow')}><Plus size={17} /></button></div>
        <div className="winter-inline-actions"><button type="button" onClick={() => addLayer('snow')}>+ Snow</button><button type="button" onClick={() => addLayer('ice')}>+ Ice</button></div>
        {active?.layers.map((layer, index) => <WinterLayerCard key={layer.id} layer={layer} index={index} layerCount={active.layers.length} selected={layer.id === activeLayer?.id} onSelect={() => updateActive(item => ({ ...item, selectedLayerId: layer.id }))} onChange={change => updateActive(item => ({ ...item, layers: item.layers.map(value => value.id === layer.id ? { ...value, ...change } : value) }))} onMove={offset => moveLayer(layer.id, offset)} onRemove={() => updateActive(item => ({ ...item, layers: item.layers.filter(value => value.id !== layer.id), selectedLayerId: item.selectedLayerId === layer.id ? item.layers.find(value => value.id !== layer.id)?.id ?? null : item.selectedLayerId }))} />)}
        {active?.layers.length === 0 && <p className="winter-hint">Create snow or ice layers to organize your map.</p>}
      </>;
      case 'categories': return <>
        <div className="winter-panel-title"><div><h2>Thresholds & categories</h2><p>Ranges may overlap or leave gaps.</p></div><button type="button" aria-label="Add category" disabled={!activeLayer} onClick={addValue}><Plus size={17} /></button></div>
        {!activeLayer ? <p className="winter-hint">Select a layer first.</p> : <>
          <p className="winter-selected-layer">Editing: <strong>{activeLayer.name}</strong></p>
          <button type="button" className="winter-secondary winter-full" onClick={addValue}>Add threshold or category</button>
          {activeLayer.values.map((value, index) => <div key={value.id} className={`winter-value-card ${value.id === activeValue?.id ? 'selected' : ''}`}>
            <button type="button" className="winter-color-select" aria-label={`Select ${value.label}`} style={{ backgroundColor: value.color }} onClick={() => updateActive(item => ({ ...item, layers: item.layers.map(layer => layer.id === activeLayer.id ? { ...layer, activeValueId: value.id } : layer) }))} />
            <label>Label<input value={value.label} onChange={event => updateActive(item => ({ ...item, layers: item.layers.map(layer => layer.id === activeLayer.id ? { ...layer, values: layer.values.map(entry => entry.id === value.id ? { ...entry, label: event.target.value } : entry) } : layer) }))} /></label>
            <label>Color<input type="color" value={value.color} onChange={event => updateActive(item => ({ ...item, layers: item.layers.map(layer => layer.id === activeLayer.id ? { ...layer, values: layer.values.map(entry => entry.id === value.id ? { ...entry, color: event.target.value } : entry) } : layer) }))} /></label>
            <label>Amount range / probability<input placeholder="e.g. 6 to 10 in, 40–60%" value={value.range} onChange={event => updateActive(item => ({ ...item, layers: item.layers.map(layer => layer.id === activeLayer.id ? { ...layer, values: layer.values.map(entry => entry.id === value.id ? { ...entry, range: event.target.value } : entry) } : layer) }))} /></label>
            <button type="button" className="winter-text-button" onClick={() => updateActive(item => ({ ...item, layers: item.layers.map(layer => layer.id === activeLayer.id ? { ...layer, values: layer.values.filter(entry => entry.id !== value.id), activeValueId: layer.activeValueId === value.id ? layer.values[index + 1]?.id ?? layer.values[index - 1]?.id ?? null : layer.activeValueId } : layer) }))}>Remove</button>
          </div>)}
        </>}
        <label className="winter-units">Amount units<select value={session.units} onChange={event => setSession(current => ({ ...current, units: event.target.value as WinterSession['units'] }))}><option value="inches">Inches</option><option value="centimeters">Centimeters</option></select></label>
      </>;
      case 'timeline': return <>
        <div className="winter-panel-title"><div><h2>Storm timeline</h2><p>Notes can stand alone or link to a window.</p></div><button type="button" aria-label="Add timeline entry" onClick={() => updateActive(item => ({ ...item, timeline: [...item.timeline, { id: makeId(), at: '', note: '', windowId: item.selectedWindowId }] }))}><Plus size={17} /></button></div>
        {active?.timeline.map(entry => <article key={entry.id} className="winter-timeline-card"><label>Time<input type="datetime-local" value={entry.at} onChange={event => updateActive(item => ({ ...item, timeline: item.timeline.map(value => value.id === entry.id ? { ...value, at: event.target.value } : value) }))} /></label><label>Linked window<select value={entry.windowId ?? ''} onChange={event => updateActive(item => ({ ...item, timeline: item.timeline.map(value => value.id === entry.id ? { ...value, windowId: event.target.value || null } : value) }))}><option value="">No window</option>{active.windows.map(window => <option key={window.id} value={window.id}>{window.name}</option>)}</select></label><label>What is changing?<textarea value={entry.note} onChange={event => updateActive(item => ({ ...item, timeline: item.timeline.map(value => value.id === entry.id ? { ...value, note: event.target.value } : value) }))} /></label><button type="button" className="winter-text-button" onClick={() => updateActive(item => ({ ...item, timeline: item.timeline.filter(value => value.id !== entry.id) }))}>Remove entry</button></article>)}
        {active?.timeline.length === 0 && <p className="winter-hint">Add forecast timing notes as the storm evolves.</p>}
      </>;
      case 'discussion': return <>
        <div className="winter-panel-title"><div><h2>Winter discussion</h2><p>Keep your reasoning with the forecast.</p></div></div>
        <label className="winter-discussion">Discussion<textarea value={active?.discussion ?? ''} placeholder="Describe the setup, uncertainty, and what would change your forecast…" onChange={event => updateActive(item => ({ ...item, discussion: event.target.value }))} /></label>
      </>;
      case 'settings': return <>
        <div className="winter-panel-title"><div><h2>Forecast options</h2><p>Local files and image output.</p></div></div>
        <p className="winter-hint">This workspace saves automatically in this browser. JSON export includes your forecast data so you can back it up or move it.</p>
        <button type="button" className="winter-secondary winter-full" onClick={exportJson}>Export forecast JSON</button><button type="button" className="winter-secondary winter-full" onClick={() => fileRef.current?.click()}>Import forecast JSON</button>
        <button type="button" className="winter-cloud winter-full" onClick={() => setSaveState('Cloud save is a Premium feature. Your local forecast is still available.')}>Premium cloud save</button>
        {active && <button type="button" className="winter-danger" onClick={() => deleteForecast(active.id)}>Delete this forecast</button>}
      </>;
    }
  })();
  const railContent = !active ? <div className="winter-empty">
    <div className="winter-empty-icon"><Snowflake size={25} /></div><h2>Plan a winter forecast</h2>
    <p>Start with an empty map, then add time windows, snowfall or ice layers, and your own categories.</p>
    <button type="button" className="winter-primary" onClick={() => createForecast()}>Start a forecast</button>
    <button type="button" className="winter-secondary" onClick={() => createForecast(true)}>Explore a sample</button>
    <p className="winter-empty-note">Your work saves on this device automatically.</p>
  </div> : <>
    <label className="winter-forecast-name">Forecast name<input value={active.name} onChange={event => updateActive(item => ({ ...item, name: event.target.value }))} /></label>
    <nav className="winter-tabs" aria-label="Forecast tools">{(['windows', 'layers', 'categories', 'timeline', 'discussion', 'settings'] as PanelTab[]).map(value => <button type="button" key={value} aria-current={tab === value ? 'page' : undefined} onClick={() => setTab(value)}>{value[0].toUpperCase() + value.slice(1)}</button>)}</nav>
    <div className="winter-panel" key={tab}>{panelContent}</div>
  </>;

  return (
    <main className={`mesoscale-workspace winter-workspace ${railOpen ? '' : 'rail-collapsed'}`} aria-label="Winter workspace">
      <header className="winter-toolbar">
        <div className="winter-title"><Snowflake size={19} aria-hidden="true" /><strong>Winter</strong><span>{active?.name ?? 'New forecast'}</span></div>
        <div className="winter-actions">
          <span className="winter-save-state" role="status">{saveState}</span>
          <button type="button" onClick={exportJson} disabled={!active} title="Export JSON"><Download size={16} /> JSON</button>
          <button type="button" onClick={() => fileRef.current?.click()} title="Import JSON"><FileUp size={16} /> Import</button>
          <button type="button" onClick={exportMap} disabled={!active} title="Export map image"><Download size={16} /> Map image</button>
          <button type="button" className="winter-cloud" onClick={() => setSaveState('Cloud save is a Premium feature. Your forecast remains saved locally.')}><Cloud size={16} /> Save to cloud</button>
          <input ref={fileRef} type="file" accept="application/json,.json" onChange={importJson} hidden />
        </div>
      </header>

      <section className={`winter-layout ${railOpen ? '' : 'winter-layout-wide'}`}>
        {railOpen && <WinterForecastRail forecasts={session.forecasts} selectedForecastId={active?.id ?? null} onNewForecast={() => createForecast()} onCollapse={() => setRailOpen(false)} onSelectForecast={selectForecast}>{railContent}</WinterForecastRail>}

        <section className="winter-map-area" aria-label="Forecast map area">
          {!railOpen && <button type="button" className="winter-expand" aria-label="Open forecast panel" onClick={() => setRailOpen(true)}><PanelLeftOpen size={17} /></button>}
          {active && <div className="winter-map-toolbar" data-export-ignore="true" aria-label="Map tools">
            <button type="button" className={mode === 'pan' ? 'active' : ''} onClick={() => setMode('pan')}>Pan</button><button type="button" className={mode === 'draw' ? 'active' : ''} disabled={!activeWindow || !activeLayer || !activeValue} onClick={() => { setTab('layers'); setMode('draw'); }}>Draw area</button><button type="button" className={mode === 'select' ? 'active' : ''} onClick={() => setMode('select')}>Select</button><button type="button" className={mode === 'edit' ? 'active' : ''} disabled={!selectedShapeId} onClick={() => setMode('edit')}>Edit vertices</button><button type="button" aria-label="Undo" title="Undo" disabled={!history.length} onClick={undo}><Undo2 size={16} /></button><button type="button" aria-label="Redo" title="Redo" disabled={!future.length} onClick={redo}><Redo2 size={16} /></button>
          </div>}
          <div className="winter-map-actions" data-export-ignore="true"><button type="button" disabled={!active} aria-pressed={compare} onClick={() => setCompare(value => !value)}>{compare ? 'Single map' : 'Compare forecasts'}</button><button type="button" disabled={!active} onClick={exportMap}>Export PNG</button></div>
          <div className={`winter-map-grid ${compare ? 'compare' : ''}`} ref={mapRef}>
            {visibleMaps.map(forecast => {
              const selected = forecast.id === active?.id;
              const selectedLayer = forecast.layers.find(item => item.id === forecast.selectedLayerId) ?? null;
              const selectedValue = selectedLayer?.values.find(value => value.id === selectedLayer.activeValueId) ?? null;
              const selectedWindow = forecast.windows.find(item => item.id === forecast.selectedWindowId) ?? null;
              return <article className={`winter-map-card ${selected ? 'active' : ''}`} key={forecast.id}>
                {compare && <button type="button" className="winter-map-card-title" data-export-ignore="true" onClick={() => selectForecast(forecast.id)}>{forecast.name}{selected && <small>Drawing target</small>}</button>}
                <div className="winter-map-canvas"><WinterMap shapes={forecast.shapes} layers={forecast.layers.map((layer, index) => ({ id: layer.id, name: layer.name, color: layer.values[0]?.color ?? COLORS[index % COLORS.length], visible: layer.visible, order: index, values: layer.values }))} activeWindowId={forecast.selectedWindowId} activeLayerId={selected ? selectedLayer?.id ?? null : null} activeValueId={selected ? selectedValue?.id ?? null : null} selectedShapeId={selected ? selectedShapeId : null} mode={selected ? mode : 'pan'} label={`${forecast.name} winter forecast map`} onDrawn={addShape} onSelect={setSelectedShapeId} onModified={modifyShape} />
                  {selected && <div className="winter-map-legend" aria-label="Map legend">{forecast.layers.filter(layer => layer.visible).flatMap(layer => layer.values.map(value => <span key={value.id}><i style={{ backgroundColor: value.color }} />{value.label}{value.range && ` · ${value.range}`}</span>))}</div>}
                </div>
                {compare && <div className="winter-map-footer" data-export-ignore="true">{selectedWindow?.name ?? 'No active time window'} · {forecast.shapes.filter(shape => shape.windowId === forecast.selectedWindowId).length} mapped areas</div>}
              </article>;
            })}
            {!active && <div className="winter-map-welcome"><Snowflake size={28} /><h2>Your map is ready</h2><p>Create a forecast to begin mapping snow and ice areas.</p><button type="button" onClick={() => createForecast()}>Start a forecast</button><span>or <button type="button" className="winter-link" onClick={() => createForecast(true)}>open a sample</button></span></div>}
          </div>
          {active && activeLayer && activeValue && activeWindow && <div className="winter-draw-context" data-export-ignore="true">Mapping <strong>{activeLayer.name}</strong> · {activeValue.label} · {activeWindow.name}</div>}
        </section>
      </section>
    </main>
  );
};
