/**
 * Winter bottom toolbar: the same tabbed strip the Severe and Forecast toolbars
 * use. Draw picks the layer and category for new shapes; Windows, Layers,
 * Timeline and Tools hold the secondary editors. Each panel edits the forecast
 * through `dispatch`, so every change is undoable.
 */
import React from 'react';
import { CalendarDays, Clock, Layers, PenTool, Wrench } from 'lucide-react';
import { Button } from '../ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { DraftField } from './WinterFields';
import {
  WINTER_MAX_HOUR,
  amountFromInput,
  amountToDisplay,
  amountUnitLabel,
  formatCategoryRange,
  makeWinterId,
  type WinterAction,
  type WinterCategory,
  type WinterForecast,
  type WinterLayer,
  type WinterLayerKind,
  type WinterLayerType,
  type WinterWindow,
  type WinterWindowKind,
} from './winterModel';

export type WinterToolbarTab = 'draw' | 'windows' | 'layers' | 'timeline' | 'tools';

const TAB_TRIGGER_CLASS =
  'tabbed-integrated-toolbar__trigger gap-2 rounded-t-xl rounded-b-none border border-transparent bg-transparent px-3 py-1.5 text-xs font-semibold shadow-none sm:text-sm';

const hoursFromInput = (text: string): number | null => {
  const value = Math.round(Number(text));
  if (!Number.isFinite(value)) return null;
  return Math.max(0, Math.min(WINTER_MAX_HOUR, value));
};

export const defaultWindowAt = (forecast: WinterForecast): WinterWindow => {
  const last = forecast.windows.reduce((max, w) => Math.max(max, w.endHour), 0);
  const startHour = last >= WINTER_MAX_HOUR - 12 ? 0 : last;
  const number = forecast.windows.length + 1;
  return {
    id: makeWinterId('w'),
    name: `Window ${number}`,
    kind: 'period',
    startHour,
    endHour: Math.min(WINTER_MAX_HOUR, startHour + 12),
  };
};

/** Four snow bands to start from; the forecaster renames and re-ranges them. */
export const defaultSnowLayer = (name = 'Snow totals'): WinterLayer => ({
  id: makeWinterId('l'),
  name,
  kind: 'snow',
  type: 'categorical',
  visible: true,
  categories: [
    { id: makeWinterId('c'), label: 'Trace to 1 in', color: '#bfdbfe', min: 0, max: 1 },
    { id: makeWinterId('c'), label: '1 to 3 in', color: '#60a5fa', min: 1, max: 3 },
    { id: makeWinterId('c'), label: '3 to 6 in', color: '#2563eb', min: 3, max: 6 },
    { id: makeWinterId('c'), label: '6 in and up', color: '#1e3a8a', min: 6, max: null },
  ],
});

export const defaultCategoryFor = (layer: WinterLayer): WinterCategory => {
  const last = layer.categories[layer.categories.length - 1];
  const min = layer.type === 'probabilistic' ? 0 : (last?.max ?? last?.min ?? 0);
  return {
    id: makeWinterId('c'),
    label: `Category ${layer.categories.length + 1}`,
    color: ['#93c5fd', '#60a5fa', '#2563eb', '#1e3a8a', '#fcd34d', '#f97316', '#dc2626'][layer.categories.length % 7],
    min,
    max: null,
  };
};

export interface WinterToolbarProps {
  forecast: WinterForecast;
  dispatch: (action: WinterAction) => void;
  windowId: string | null;
  layerId: string | null;
  categoryId: string | null;
  onWindowId: (id: string | null) => void;
  onLayerId: (id: string | null) => void;
  onCategoryId: (id: string | null) => void;
  tab: WinterToolbarTab;
  onTabChange: (tab: WinterToolbarTab) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onImport: () => void;
  onExportJson: () => void;
  onLoadExample: () => void;
  onClear: () => void;
  shapeSelected: boolean;
  onDeleteShape: () => void;
}

/** The Draw tab: which layer and category the next shape uses. */
const DrawPanel: React.FC<Pick<WinterToolbarProps, 'forecast' | 'layerId' | 'categoryId' | 'onLayerId' | 'onCategoryId'>> = ({
  forecast,
  layerId,
  categoryId,
  onLayerId,
  onCategoryId,
}) => {
  const layer = forecast.layers.find((l) => l.id === layerId) ?? null;
  return (
    <div className="winter-panel">
      <div className="winter-panel__row" role="group" aria-label="Layer for new shapes">
        <span className="winter-panel__label">Layer</span>
        {forecast.layers.length === 0 ? <span className="winter-muted">Add a layer on the Layers tab first.</span> : null}
        {forecast.layers.map((l) => (
          <button key={l.id} type="button" className="winter-chip" aria-pressed={l.id === layerId} onClick={() => onLayerId(l.id)}>
            {l.name}
          </button>
        ))}
      </div>
      <div className="winter-panel__row" role="group" aria-label="Category for new shapes">
        <span className="winter-panel__label">Category</span>
        {layer && layer.categories.length === 0 ? <span className="winter-muted">This layer has no categories yet.</span> : null}
        {layer?.categories.map((c) => (
          <button
            key={c.id}
            type="button"
            className="winter-chip winter-chip--swatch"
            aria-pressed={c.id === categoryId}
            onClick={() => onCategoryId(c.id)}
          >
            <span className="winter-swatch" style={{ background: c.color }} aria-hidden="true" />
            {c.label}
            <span className="winter-muted">{formatCategoryRange(c, layer, forecast.units)}</span>
          </button>
        ))}
      </div>
      <p className="winter-panel__hint">Pick a category, then draw on the map. Shapes can overlap and leave gaps; you make every call.</p>
    </div>
  );
};

/** The Windows tab: time windows as bars on one hour axis, with their settings below. */
const WindowsPanel: React.FC<Pick<WinterToolbarProps, 'forecast' | 'dispatch' | 'windowId' | 'onWindowId'>> = ({
  forecast,
  dispatch,
  windowId,
  onWindowId,
}) => {
  const update = (window: WinterWindow, patch: Partial<Omit<WinterWindow, 'id'>>): void => {
    dispatch({ type: 'updateWindow', id: window.id, patch });
  };
  return (
    <div className="winter-panel">
      <div className="winter-lanes" aria-label="Time windows on the hour axis">
        {forecast.windows.map((w) => (
          <div className="winter-lane" key={w.id}>
            <button
              type="button"
              className="winter-lane__bar"
              aria-pressed={w.id === windowId}
              style={{ left: `${(w.startHour / WINTER_MAX_HOUR) * 100}%`, width: `${((w.endHour - w.startHour) / WINTER_MAX_HOUR) * 100}%` }}
              onClick={() => onWindowId(w.id)}
            >
              {w.name}
            </button>
          </div>
        ))}
        <div className="winter-lanes__axis" aria-hidden="true">
          <span>0 h</span>
          <span>48 h</span>
          <span>{WINTER_MAX_HOUR} h</span>
        </div>
      </div>
      <div className="winter-table">
        {forecast.windows.map((w) => (
          <div className="winter-table__row winter-table__row--window" key={w.id}>
            <DraftField label="Window name" value={w.name} maxLength={60} onCommit={(text) => { update(w, { name: text.trim() || w.name }); }} />
            <select
              aria-label="Window kind"
              className="winter-field"
              value={w.kind}
              onChange={(event) => update(w, { kind: event.target.value as WinterWindowKind })}
            >
              <option value="period">Period</option>
              <option value="event">Event</option>
            </select>
            <DraftField
              label="Start hour"
              type="number"
              min={0}
              max={WINTER_MAX_HOUR}
              value={String(w.startHour)}
              className="winter-field winter-field--num"
              onCommit={(text) => {
                const start = hoursFromInput(text);
                if (start === null || start >= w.endHour) return false;
                update(w, { startHour: start });
              }}
            />
            <DraftField
              label="End hour"
              type="number"
              min={0}
              max={WINTER_MAX_HOUR}
              value={String(w.endHour)}
              className="winter-field winter-field--num"
              onCommit={(text) => {
                const end = hoursFromInput(text);
                if (end === null || end <= w.startHour) return false;
                update(w, { endHour: end });
              }}
            />
            <Button type="button" variant="ghost" size="sm" aria-pressed={w.id === windowId} onClick={() => onWindowId(w.id)}>
              {w.id === windowId ? 'Showing' : 'Show'}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => dispatch({ type: 'removeWindow', id: w.id })} aria-label={`Remove ${w.name}`}>
              Remove
            </Button>
          </div>
        ))}
      </div>
      <div className="winter-panel__row">
        <Button
          type="button"
          size="sm"
          onClick={() => {
            const window = defaultWindowAt(forecast);
            dispatch({ type: 'addWindow', window });
            onWindowId(window.id);
          }}
        >
          Add time window
        </Button>
        <span className="winter-muted">Windows may overlap or leave gaps. {forecast.windows.length} in this forecast.</span>
      </div>
    </div>
  );
};

/** Category editor for the selected layer: label, colour and range, in the forecast's units. */
const CategoryEditor: React.FC<{ forecast: WinterForecast; layer: WinterLayer; dispatch: (a: WinterAction) => void }> = ({ forecast, layer, dispatch }) => {
  const unit = amountUnitLabel(layer, forecast.units);
  const setRange = (category: WinterCategory, edge: 'min' | 'max', text: string): boolean => {
    const value = amountFromInput(text, layer, forecast.units);
    if (value === undefined) return false;
    dispatch({ type: 'updateCategory', layerId: layer.id, categoryId: category.id, patch: { [edge]: value } });
    return true;
  };
  return (
    <div className="winter-category-editor">
      <div className="winter-table__row winter-table__row--head" aria-hidden="true">
        <span>Colour</span>
        <span>Label</span>
        <span>From ({unit})</span>
        <span>To ({unit})</span>
        <span />
      </div>
      {layer.categories.map((c) => (
        <div className="winter-table__row winter-table__row--category" key={c.id}>
          <DraftField
            type="color"
            label={`Colour for ${c.label}`}
            value={c.color}
            className="winter-color"
            onCommit={(text) => { dispatch({ type: 'updateCategory', layerId: layer.id, categoryId: c.id, patch: { color: text } }); }}
          />
          <DraftField
            label="Category label"
            value={c.label}
            maxLength={60}
            onCommit={(text) => { dispatch({ type: 'updateCategory', layerId: layer.id, categoryId: c.id, patch: { label: text.trim() || c.label } }); }}
          />
          <DraftField
            type="number"
            step="any"
            label={`From, ${unit}`}
            placeholder="none"
            value={amountToDisplay(c.min, layer, forecast.units)?.toString() ?? ''}
            className="winter-field winter-field--num"
            onCommit={(text) => setRange(c, 'min', text)}
          />
          <DraftField
            type="number"
            step="any"
            label={`To, ${unit}`}
            placeholder="and up"
            value={amountToDisplay(c.max, layer, forecast.units)?.toString() ?? ''}
            className="winter-field winter-field--num"
            onCommit={(text) => setRange(c, 'max', text)}
          />
          <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${c.label}`} onClick={() => dispatch({ type: 'removeCategory', layerId: layer.id, categoryId: c.id })}>
            Remove
          </Button>
        </div>
      ))}
      <div className="winter-panel__row">
        <Button type="button" size="sm" onClick={() => dispatch({ type: 'addCategory', layerId: layer.id, category: defaultCategoryFor(layer) })}>
          Add category
        </Button>
        <span className="winter-muted">Leave “to” empty for “and up”. Overlaps and gaps are allowed.</span>
      </div>
    </div>
  );
};

/** The Layers tab: stack order, visibility, the layer's categories, and adding layers. */
const LayersPanel: React.FC<Pick<WinterToolbarProps, 'forecast' | 'dispatch' | 'layerId' | 'onLayerId'>> = ({ forecast, dispatch, layerId, onLayerId }) => {
  const [name, setName] = React.useState('');
  const [kind, setKind] = React.useState<WinterLayerKind>('snow');
  const [type, setType] = React.useState<WinterLayerType>('categorical');
  const selected = forecast.layers.find((l) => l.id === layerId) ?? null;

  const addLayer = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const layer: WinterLayer = {
      id: makeWinterId('l'),
      name: trimmed,
      kind,
      type,
      visible: true,
      categories: type === 'probabilistic'
        ? [
            { id: makeWinterId('c'), label: 'Low chance', color: '#a5f3fc', min: 10, max: 30 },
            { id: makeWinterId('c'), label: 'High chance', color: '#0e7490', min: 30, max: 100 },
          ]
        : [{ id: makeWinterId('c'), label: 'Category 1', color: '#60a5fa', min: 0, max: null }],
    };
    dispatch({ type: 'addLayer', layer });
    onLayerId(layer.id);
    setName('');
  };

  return (
    <div className="winter-panel winter-panel--split">
      <div className="winter-panel__column">
        <ul className="winter-layer-list" aria-label="Layers">
          {forecast.layers.map((l, index) => (
            <li key={l.id} className="winter-layer-row" data-selected={l.id === layerId ? 'true' : 'false'}>
              <label className="winter-check">
                <input
                  type="checkbox"
                  checked={l.visible}
                  onChange={(event) => dispatch({ type: 'updateLayer', id: l.id, patch: { visible: event.target.checked } })}
                />
                Show
              </label>
              <button type="button" className="winter-layer-row__name" aria-pressed={l.id === layerId} onClick={() => onLayerId(l.id)}>
                {l.name}
                <span className="winter-muted">{l.kind === 'snow' ? 'Snow' : 'Ice'} · {l.type === 'probabilistic' ? 'Probabilistic' : 'Categorical'}</span>
              </button>
              <Button type="button" variant="ghost" size="sm" disabled={index === 0} aria-label={`Move ${l.name} up`} onClick={() => dispatch({ type: 'moveLayer', id: l.id, direction: -1 })}>
                Up
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={index === forecast.layers.length - 1} aria-label={`Move ${l.name} down`} onClick={() => dispatch({ type: 'moveLayer', id: l.id, direction: 1 })}>
                Down
              </Button>
            </li>
          ))}
        </ul>
        <form className="winter-add-layer" onSubmit={addLayer}>
          <input className="winter-field" aria-label="New layer name" placeholder="Layer name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <select className="winter-field" aria-label="New layer kind" value={kind} onChange={(e) => setKind(e.target.value as WinterLayerKind)}>
            <option value="snow">Snow</option>
            <option value="ice">Ice</option>
          </select>
          <select className="winter-field" aria-label="New layer type" value={type} onChange={(e) => setType(e.target.value as WinterLayerType)}>
            <option value="categorical">Categorical</option>
            <option value="probabilistic">Probabilistic</option>
          </select>
          <Button type="submit" size="sm">Add layer</Button>
        </form>
      </div>
      <div className="winter-panel__column">
        {selected ? (
          <>
            <div className="winter-panel__row">
              <DraftField label="Layer name" value={selected.name} maxLength={60} className="winter-field winter-field--wide" onCommit={(text) => { dispatch({ type: 'updateLayer', id: selected.id, patch: { name: text.trim() || selected.name } }); }} />
              <label className="winter-inline">
                Amounts
                <select className="winter-field" value={forecast.units} onChange={(e) => dispatch({ type: 'setUnits', units: e.target.value === 'cm' ? 'cm' : 'in' })}>
                  <option value="in">inches</option>
                  <option value="cm">centimetres</option>
                </select>
              </label>
              <Button type="button" variant="ghost" size="sm" onClick={() => { dispatch({ type: 'removeLayer', id: selected.id }); onLayerId(null); }}>
                Delete layer
              </Button>
            </div>
            <CategoryEditor forecast={forecast} layer={selected} dispatch={dispatch} />
          </>
        ) : (
          <p className="winter-muted">Select a layer to edit its categories.</p>
        )}
      </div>
    </div>
  );
};

/** The Timeline tab: storm entries in hour order, each optionally linked to a window. */
const TimelinePanel: React.FC<Pick<WinterToolbarProps, 'forecast' | 'dispatch'>> = ({ forecast, dispatch }) => {
  const [hour, setHour] = React.useState('0');
  const [text, setText] = React.useState('');
  const [windowLink, setWindowLink] = React.useState('');
  const entries = [...forecast.timeline].sort((a, b) => a.hour - b.hour);
  const windowOptions = (
    <>
      <option value="">Not linked</option>
      {forecast.windows.map((w) => (
        <option key={w.id} value={w.id}>{w.name}</option>
      ))}
    </>
  );
  const add = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const clean = text.trim();
    const parsed = hoursFromInput(hour);
    if (!clean || parsed === null) return;
    dispatch({ type: 'addTimelineEntry', entry: { id: makeWinterId('t'), hour: parsed, text: clean, windowId: windowLink || null } });
    setText('');
  };
  return (
    <div className="winter-panel">
      <div className="winter-table">
        {entries.length === 0 ? <p className="winter-muted">No storm timeline entries yet.</p> : null}
        {entries.map((t) => (
          <div className="winter-table__row winter-table__row--timeline" key={t.id}>
            <DraftField
              type="number"
              min={0}
              max={WINTER_MAX_HOUR}
              label="Hour"
              value={String(t.hour)}
              className="winter-field winter-field--num"
              onCommit={(value) => {
                const parsed = hoursFromInput(value);
                if (parsed === null) return false;
                dispatch({ type: 'updateTimelineEntry', id: t.id, patch: { hour: parsed } });
              }}
            />
            <DraftField label="Entry" value={t.text} maxLength={200} onCommit={(value) => { dispatch({ type: 'updateTimelineEntry', id: t.id, patch: { text: value.trim() || t.text } }); }} />
            <select
              aria-label="Linked window"
              className="winter-field"
              value={t.windowId ?? ''}
              onChange={(event) => dispatch({ type: 'updateTimelineEntry', id: t.id, patch: { windowId: event.target.value || null } })}
            >
              {windowOptions}
            </select>
            <Button type="button" variant="ghost" size="sm" aria-label={`Remove entry at ${t.hour} hours`} onClick={() => dispatch({ type: 'removeTimelineEntry', id: t.id })}>
              Remove
            </Button>
          </div>
        ))}
      </div>
      <form className="winter-panel__row winter-add-timeline" onSubmit={add}>
        <input className="winter-field winter-field--num" type="number" min={0} max={WINTER_MAX_HOUR} aria-label="Hour for new entry" value={hour} onChange={(e) => setHour(e.target.value)} />
        <input className="winter-field winter-field--wide" aria-label="New timeline entry" placeholder="What happened" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} />
        <select className="winter-field" aria-label="Link new entry to a window" value={windowLink} onChange={(e) => setWindowLink(e.target.value)}>
          {windowOptions}
        </select>
        <Button type="submit" size="sm">Add entry</Button>
      </form>
    </div>
  );
};

/** The Tools tab: history, file copies, clearing, and the cloud save that is not built yet. */
const ToolsPanel: React.FC<Pick<WinterToolbarProps, 'canUndo' | 'canRedo' | 'onUndo' | 'onRedo' | 'onImport' | 'onExportJson' | 'onLoadExample' | 'onClear' | 'forecast' | 'dispatch'>> = ({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onImport,
  onExportJson,
  onLoadExample,
  onClear,
  forecast,
  dispatch,
}) => (
  <div className="winter-panel winter-tools">
    <div className="winter-panel__row" role="group" aria-label="History">
      <Button type="button" variant="outline" size="sm" disabled={!canUndo} onClick={onUndo}>Undo</Button>
      <Button type="button" variant="outline" size="sm" disabled={!canRedo} onClick={onRedo}>Redo</Button>
    </div>
    <div className="winter-panel__row" role="group" aria-label="Files">
      <Button type="button" variant="outline" size="sm" onClick={onExportJson}>Export JSON</Button>
      <Button type="button" variant="outline" size="sm" onClick={onImport}>Import JSON</Button>
      <Button type="button" variant="outline" size="sm" onClick={onLoadExample}>Load example</Button>
    </div>
    <div className="winter-panel__row" role="group" aria-label="Units">
      <label className="winter-inline">
        Amounts shown in
        <select className="winter-field" value={forecast.units} onChange={(e) => dispatch({ type: 'setUnits', units: e.target.value === 'cm' ? 'cm' : 'in' })}>
          <option value="in">inches</option>
          <option value="cm">centimetres</option>
        </select>
      </label>
    </div>
    <div className="winter-panel__row" role="group" aria-label="Cloud save">
      <Button type="button" variant="outline" size="sm" disabled aria-describedby="winter-cloud-note">Cloud save</Button>
      <span className="winter-chip winter-chip--premium">Premium</span>
      <span id="winter-cloud-note" className="winter-muted">Not built yet. This forecast is saved only in this browser.</span>
    </div>
    <div className="winter-panel__row" role="group" aria-label="Danger zone">
      <Button type="button" variant="ghost" size="sm" onClick={onClear}>Clear forecast</Button>
    </div>
  </div>
);

export const WinterToolbar: React.FC<WinterToolbarProps> = (props) => {
  const { tab, onTabChange, forecast, shapeSelected, onDeleteShape, layerId, categoryId } = props;
  const layer = forecast.layers.find((l) => l.id === layerId) ?? null;
  const category = layer?.categories.find((c) => c.id === categoryId) ?? null;
  return (
    <section className="winter-toolbar" aria-label="Winter toolbar">
      <Tabs value={tab} onValueChange={(value) => onTabChange(value as WinterToolbarTab)} className="winter-toolbar__tabs">
        <div className="winter-toolbar__bar">
          <TabsList className="tabbed-integrated-toolbar__tabs-list relative z-10 mb-[-1px] h-auto gap-1 bg-transparent p-0" aria-label="Winter toolbar sections">
            <TabsTrigger value="draw" className={TAB_TRIGGER_CLASS}><PenTool className="h-4 w-4" />Draw</TabsTrigger>
            <TabsTrigger value="windows" className={TAB_TRIGGER_CLASS}><CalendarDays className="h-4 w-4" />Windows</TabsTrigger>
            <TabsTrigger value="layers" className={TAB_TRIGGER_CLASS}><Layers className="h-4 w-4" />Layers</TabsTrigger>
            <TabsTrigger value="timeline" className={TAB_TRIGGER_CLASS}><Clock className="h-4 w-4" />Timeline</TabsTrigger>
            <TabsTrigger value="tools" className={TAB_TRIGGER_CLASS}><Wrench className="h-4 w-4" />Tools</TabsTrigger>
          </TabsList>
          <div className="winter-toolbar__context" aria-live="polite">
            {shapeSelected ? (
              <Button type="button" variant="outline" size="sm" onClick={onDeleteShape}>Delete selected shape</Button>
            ) : null}
            <span className="winter-muted">
              {layer && category ? `Drawing: ${layer.name} · ${category.label}` : 'Choose a layer and category to draw'}
            </span>
          </div>
        </div>
        <div className="winter-toolbar__body">
          <TabsContent value="draw"><DrawPanel forecast={forecast} layerId={props.layerId} categoryId={props.categoryId} onLayerId={props.onLayerId} onCategoryId={props.onCategoryId} /></TabsContent>
          <TabsContent value="windows"><WindowsPanel forecast={forecast} dispatch={props.dispatch} windowId={props.windowId} onWindowId={props.onWindowId} /></TabsContent>
          <TabsContent value="layers"><LayersPanel forecast={forecast} dispatch={props.dispatch} layerId={layerId} onLayerId={props.onLayerId} /></TabsContent>
          <TabsContent value="timeline"><TimelinePanel forecast={forecast} dispatch={props.dispatch} /></TabsContent>
          <TabsContent value="tools">
            <ToolsPanel
              canUndo={props.canUndo}
              canRedo={props.canRedo}
              onUndo={props.onUndo}
              onRedo={props.onRedo}
              onImport={props.onImport}
              onExportJson={props.onExportJson}
              onLoadExample={props.onLoadExample}
              onClear={props.onClear}
              forecast={forecast}
              dispatch={props.dispatch}
            />
          </TabsContent>
        </div>
      </Tabs>
    </section>
  );
};

