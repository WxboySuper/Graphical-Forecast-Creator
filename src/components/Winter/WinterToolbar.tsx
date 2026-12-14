/**
 * Winter bottom toolbar: the tabbed toolbar pattern from the Severe and
 * Custom workspaces, with Winter sections for drawing, time windows, layers
 * and categories, and saving and export tools. The map keeps the height;
 * everything here lives in short horizontal sections inside the tray.
 */
import React, { useRef, useState } from 'react';
import { CalendarRange, Layers, PenTool, Wrench, ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Button } from '../ui/button';
import '../IntegratedToolbar/IntegratedToolbar.css';
import {
  displayAmount, findLayer, findWindow, formatCategoryRange, formatWindowTime, resolveWindowPolygons, storeAmount,
  type WinterCategory, type WinterLayer, type WinterState, type WinterTool, type WinterWindow,
} from './winterModel';

type ToolbarTab = 'draw' | 'windows' | 'layers' | 'tools';

export interface WinterToolbarProps {
  state: WinterState;
  tool: WinterTool;
  selectedPolygonId: string | null;
  selectedPolygonLabel: string | null;
  onSelectPolygon: (id: string | null) => void;
  autosaveLabel: string;
  cloudMeta: string;
  onToolChange: (tool: WinterTool) => void;
  onSelectWindow: (id: string) => void;
  onToggleCompare: (id: string, checked: boolean) => void;
  onAddWindow: (input: { name: string; kind: WinterWindow['kind']; startISO: string; endISO: string }) => void;
  onSelectLayer: (id: string) => void;
  onSelectDrawCategory: (id: string) => void;
  onToggleLayerVisible: (id: string) => void;
  onMoveLayer: (id: string, dir: -1 | 1) => void;
  onAddLayer: () => void;
  onRenameLayer: (name: string) => void;
  onLayerKindChange: (patch: Partial<Pick<WinterLayer, 'hazard' | 'style'>>) => void;
  onUpdateCategory: (categoryId: string, patch: Partial<WinterCategory>) => void;
  onAddCategory: () => void;
  onDeleteCategory: (categoryId: string) => void;
  onUnitsChange: (units: WinterState['units']) => void;
  onImportFile: (file: File) => void;
  onExportJson: () => void;
  onExportImage: () => void;
  onCloudSave: () => void;
  onCloudOpen: () => void;
  onCloudExport: () => void;
  onCloudDelete: () => void;
  onClearLocal: () => void;
  onLoadExample: () => void;
}

/** Section shell matching the integrated toolbar section pattern. */
const ToolbarSection: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <div className="tabbed-integrated-toolbar__section winter-toolbar__section">
    <div className="tabbed-integrated-toolbar__section-label-column">
      <span className="tabbed-integrated-toolbar__section-label">{label}</span>
      {hint ? <span className="tabbed-integrated-toolbar__section-hint">{hint}</span> : null}
    </div>
    <div className="tabbed-integrated-toolbar__section-content winter-toolbar__section-content">{children}</div>
  </div>
);

const DrawPanel: React.FC<WinterToolbarProps> = (props) => {
  const { state } = props;
  const layer = findLayer(state, state.selectedLayerId);
  const activeWin = findWindow(state, state.activeWindowId);
  return (
    <div className="tabbed-integrated-toolbar__row winter-toolbar__row">
      <div className="winter-toolbar__sections">
        <ToolbarSection label="Drawing with" hint="Pickers">
          <div className="winter-field-row">
            <span className="winter-field">
              <label htmlFor="winter-draw-window">Time window</label>
              <select
                id="winter-draw-window"
                className="winter-input"
                value={state.activeWindowId ?? ''}
                onChange={(event) => props.onSelectWindow(event.target.value)}
                disabled={state.windows.length === 0}
              >
                {state.windows.length === 0 ? <option value="">No windows</option> : null}
                {state.windows.map((win) => <option key={win.id} value={win.id}>{win.name}</option>)}
              </select>
            </span>
            <span className="winter-field">
              <label htmlFor="winter-draw-layer">Layer</label>
              <select
                id="winter-draw-layer"
                className="winter-input"
                value={state.selectedLayerId ?? ''}
                onChange={(event) => props.onSelectLayer(event.target.value)}
                disabled={state.layers.length === 0}
              >
                {state.layers.length === 0 ? <option value="">No layers</option> : null}
                {state.layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </span>
            <span className="winter-field">
              <label htmlFor="winter-draw-category">Category</label>
              <select
                id="winter-draw-category"
                className="winter-input"
                value={state.drawCategoryId ?? ''}
                onChange={(event) => props.onSelectDrawCategory(event.target.value)}
                disabled={!layer || layer.categories.length === 0}
              >
                {!layer || layer.categories.length === 0 ? <option value="">No categories</option> : null}
                {layer?.categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.label} · {formatCategoryRange(layer, category, state.units)}
                  </option>
                ))}
              </select>
            </span>
          </div>
        </ToolbarSection>

        <ToolbarSection label="Tool" hint="Also on the map">
          <div className="winter-tool-switch" role="group" aria-label="Polygon tool">
            {(['select', 'draw', 'edit', 'delete'] as const).map((tool) => (
              <button
                key={tool}
                type="button"
                className="winter-tool-btn"
                aria-pressed={props.tool === tool}
                onClick={() => props.onToolChange(tool)}
              >
                {tool[0].toUpperCase() + tool.slice(1)}
              </button>
            ))}
          </div>
          <span className="winter-field">
            <label htmlFor="winter-selected-polygon">Polygon on this window</label>
            <select
              id="winter-selected-polygon"
              className="winter-input"
              value={props.selectedPolygonId ?? ''}
              onChange={(event) => props.onSelectPolygon(event.target.value || null)}
              disabled={!activeWin}
            >
              <option value="">None selected</option>
              {activeWin ? resolveWindowPolygons(state, activeWin.id).map(({ polygon, layer }) => (
                <option key={polygon.id} value={polygon.id}>{polygon.label} · {layer.name}</option>
              )) : null}
            </select>
          </span>
          <p className="winter-toolbar-note" role="status">
            {props.selectedPolygonLabel
              ? `Selected polygon: ${props.selectedPolygonLabel}`
              : activeWin
                ? `Drawing goes on ${activeWin.name}. Click a polygon on the map or pick it here.`
                : 'Name a window below, then draw on the map.'}
          </p>
        </ToolbarSection>

        <ToolbarSection label="Units" hint="Amounts only">
          <span className="winter-field">
            <label htmlFor="winter-units">Show amounts in</label>
            <select
              id="winter-units"
              className="winter-input"
              value={state.units}
              onChange={(event) => props.onUnitsChange(event.target.value as WinterState['units'])}
            >
              <option value="in">Inches</option>
              <option value="cm">Centimetres</option>
            </select>
          </span>
        </ToolbarSection>
      </div>
    </div>
  );
};

const WindowsPanel: React.FC<WinterToolbarProps> = (props) => {
  const { state } = props;
  const [name, setName] = useState('Sunday cleanup burst');
  const [kind, setKind] = useState<WinterWindow['kind']>('Event');
  const [start, setStart] = useState('2026-12-20T00:00');
  const [end, setEnd] = useState('2026-12-20T08:00');

  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!name.trim() || !start || !end) return;
    const startDate = new Date(start);
    const endDate = new Date(end);
    if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime()) || endDate <= startDate) return;
    props.onAddWindow({ name: name.trim(), kind, startISO: startDate.toISOString(), endISO: endDate.toISOString() });
    setName('New window');
  };

  return (
    <div className="tabbed-integrated-toolbar__row winter-toolbar__row">
      <div className="winter-toolbar__sections">
        <ToolbarSection label="Time windows" hint="Overlap and gaps allowed">
          {state.windows.length === 0 ? (
            <p className="winter-toolbar-note">No windows yet. Add one, then draw on the map.</p>
          ) : (
            <div className="winter-window-cards">
              {state.windows.map((win) => {
                const active = win.id === state.activeWindowId;
                const comparing = state.compareIds.includes(win.id);
                return (
                  <div key={win.id} className={`winter-window-card${active ? ' is-active' : ''}`}>
                    <button
                      type="button"
                      className="winter-window-card__main"
                      aria-pressed={active}
                      onClick={() => props.onSelectWindow(win.id)}
                    >
                      <span className="winter-window-card__name">{win.name}</span>
                      <span className="winter-window-card__meta">
                        {win.kind} · {formatWindowTime(win.startISO)} to {formatWindowTime(win.endISO)}
                      </span>
                    </button>
                    <label className="winter-window-card__compare">
                      <input
                        type="checkbox"
                        checked={comparing}
                        onChange={(event) => props.onToggleCompare(win.id, event.target.checked)}
                      />
                      Compare
                    </label>
                  </div>
                );
              })}
            </div>
          )}
        </ToolbarSection>

        <ToolbarSection label="New window" hint="Period or event">
          <form className="winter-window-form" onSubmit={handleSubmit}>
            <span className="winter-field">
              <label htmlFor="winter-new-window-name">Name</label>
              <input id="winter-new-window-name" className="winter-input" type="text" value={name} onChange={(e) => setName(e.target.value)} required />
            </span>
            <span className="winter-field">
              <label htmlFor="winter-new-window-kind">Kind</label>
              <select id="winter-new-window-kind" className="winter-input" value={kind} onChange={(e) => setKind(e.target.value as WinterWindow['kind'])}>
                <option>Period</option>
                <option>Event</option>
              </select>
            </span>
            <span className="winter-field">
              <label htmlFor="winter-new-window-start">Starts</label>
              <input id="winter-new-window-start" className="winter-input" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required />
            </span>
            <span className="winter-field">
              <label htmlFor="winter-new-window-end">Ends</label>
              <input id="winter-new-window-end" className="winter-input" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} required />
            </span>
            <Button type="submit" size="sm">Add window</Button>
          </form>
          <p className="winter-toolbar-note">
            Tick Compare on up to three windows to put their forecasts side by side on the map.
          </p>
        </ToolbarSection>
      </div>
    </div>
  );
};

const LayersPanel: React.FC<WinterToolbarProps> = (props) => {
  const { state } = props;
  const layer = findLayer(state, state.selectedLayerId);

  return (
    <div className="tabbed-integrated-toolbar__row winter-toolbar__row">
      <div className="winter-toolbar__sections">
        <ToolbarSection label="Layers" hint="Snow or ice">
          <div className="winter-layer-tools">
            <Button type="button" size="sm" variant="outline" onClick={props.onAddLayer}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Add layer
            </Button>
            {layer ? (
              <>
                <span className="winter-field">
                  <label htmlFor="winter-layer-name">Selected layer name</label>
                  <input
                    id="winter-layer-name"
                    className="winter-input"
                    type="text"
                    value={layer.name}
                    onChange={(event) => props.onRenameLayer(event.target.value)}
                  />
                </span>
                <span className="winter-field">
                  <label htmlFor="winter-layer-hazard">Hazard</label>
                  <select
                    id="winter-layer-hazard"
                    className="winter-input"
                    value={layer.hazard}
                    onChange={(event) => props.onLayerKindChange({ hazard: event.target.value as WinterLayer['hazard'] })}
                  >
                    <option>Snow</option>
                    <option>Ice</option>
                  </select>
                </span>
                <span className="winter-field">
                  <label htmlFor="winter-layer-style">Kind</label>
                  <select
                    id="winter-layer-style"
                    className="winter-input"
                    value={layer.style}
                    onChange={(event) => props.onLayerKindChange({ style: event.target.value as WinterLayer['style'] })}
                  >
                    <option>Categorical</option>
                    <option>Probabilistic</option>
                  </select>
                </span>
              </>
            ) : null}
          </div>
          <div className="winter-layer-list" role="list" aria-label="Winter layers">
            {state.layers.length === 0 ? (
              <p className="winter-toolbar-note">No layers yet. Add a snow layer to start drawing amounts.</p>
            ) : state.layers.map((l, index) => {
              const selected = l.id === state.selectedLayerId;
              return (
                <div key={l.id} role="listitem" className={`winter-layer-row${selected ? ' is-selected' : ''}`}>
                  <button
                    type="button"
                    className="winter-layer-row__main"
                    aria-pressed={selected}
                    onClick={() => props.onSelectLayer(l.id)}
                  >
                    <span className="winter-layer-row__name">{l.name}</span>
                    <span className={`badge ${l.hazard === 'Ice' ? 'ice' : 'snow'}`}>{l.hazard}</span>
                    <span className={`badge${l.style === 'Probabilistic' ? ' prob' : ''}`}>{l.style}</span>
                  </button>
                  <button
                    type="button"
                    className="winter-layer-row__btn"
                    aria-pressed={l.visible}
                    aria-label={`${l.visible ? 'Hide' : 'Show'} ${l.name}`}
                    onClick={() => props.onToggleLayerVisible(l.id)}
                  >
                    {l.visible ? 'Shown' : 'Hidden'}
                  </button>
                  <button
                    type="button"
                    className="winter-layer-row__btn"
                    aria-label={`Move ${l.name} up`}
                    disabled={index === 0}
                    onClick={() => props.onMoveLayer(l.id, -1)}
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="winter-layer-row__btn"
                    aria-label={`Move ${l.name} down`}
                    disabled={index === state.layers.length - 1}
                    onClick={() => props.onMoveLayer(l.id, 1)}
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </ToolbarSection>

        <ToolbarSection
          label={layer ? `Categories for ${layer.name}` : 'Categories'}
          hint="Your label, color, range"
        >
          {!layer ? (
            <p className="winter-toolbar-note">Pick or add a layer first. Categories belong to a layer.</p>
          ) : (
            <>
              <div className="winter-category-head" aria-hidden="true">
                <span>Color</span><span>Label</span><span>From</span><span>To</span><span />
              </div>
              <div className="winter-category-list">
                {layer.categories.length === 0 ? (
                  <p className="winter-toolbar-note">This layer has no categories yet.</p>
                ) : layer.categories.map((category) => (
                  <div key={category.id} className="winter-category-row">
                    <input
                      type="color"
                      value={category.color}
                      aria-label={`Color for ${category.label}`}
                      onChange={(event) => props.onUpdateCategory(category.id, { color: event.target.value })}
                    />
                    <input
                      type="text"
                      className="winter-input"
                      value={category.label}
                      aria-label={`Label for category ${category.label}`}
                      onChange={(event) => props.onUpdateCategory(category.id, { label: event.target.value })}
                    />
                    <input
                      type="number"
                      className="winter-input winter-input--num"
                      min="0"
                      step="any"
                      value={displayAmount(layer, category.min, state.units)}
                      placeholder="Any"
                      aria-label={`From amount for ${category.label}`}
                      onChange={(event) => props.onUpdateCategory(category.id, { min: storeAmount(layer, event.target.value, state.units) })}
                    />
                    <input
                      type="number"
                      className="winter-input winter-input--num"
                      min="0"
                      step="any"
                      value={displayAmount(layer, category.max, state.units)}
                      placeholder="Any"
                      aria-label={`To amount for ${category.label}`}
                      onChange={(event) => props.onUpdateCategory(category.id, { max: storeAmount(layer, event.target.value, state.units) })}
                    />
                    <button
                      type="button"
                      className="winter-layer-row__btn"
                      aria-label={`Delete category ${category.label}`}
                      onClick={() => props.onDeleteCategory(category.id)}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
              <div className="winter-category-foot">
                <p className="winter-toolbar-note">
                  {layer.unit === 'percent'
                    ? 'Amounts here are chances, in percent. Thresholds can overlap or leave gaps.'
                    : `Amounts are in ${state.units === 'cm' ? 'centimetres' : 'inches'}. Ranges can overlap or leave gaps, and nothing gets renumbered for you.`}
                </p>
                <Button type="button" size="sm" variant="outline" onClick={props.onAddCategory}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {layer.style === 'Probabilistic' ? 'Add threshold' : 'Add category'}
                </Button>
              </div>
            </>
          )}
        </ToolbarSection>
      </div>
    </div>
  );
};

const ToolsPanel: React.FC<WinterToolbarProps> = (props) => {
  const { state } = props;
  const layer = findLayer(state, state.selectedLayerId);
  const fileRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="tabbed-integrated-toolbar__row winter-toolbar__row">
      <div className="winter-toolbar__sections">
        <ToolbarSection label="Saving" hint={props.autosaveLabel}>
          <div className="winter-tool-actions">
            <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
              Import JSON
            </Button>
            <input
              ref={fileRef}
              className="sr-only"
              type="file"
              accept=".json,application/json"
              aria-label="Import a Winter JSON file"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) props.onImportFile(file);
                event.target.value = '';
              }}
            />
            <Button type="button" size="sm" variant="load" onClick={props.onExportJson}>Export JSON</Button>
            <Button type="button" size="sm" variant="export" onClick={props.onExportImage}>Export image</Button>
            <Button type="button" size="sm" onClick={props.onCloudSave}>
              Cloud save <span className="badge">Premium</span>
            </Button>
          </div>
          <p className="winter-toolbar-note">
            Work autosaves on this device as you go. JSON import and export always work here.
          </p>
        </ToolbarSection>

        <ToolbarSection label="Cloud copy" hint="Lapsed Premium rules">
          <div className="winter-cloud-row">
            <span className="winter-cloud-row__meta">
              <strong>Example storm deck</strong>
              <span>{props.cloudMeta}</span>
            </span>
            <Button type="button" size="sm" variant="outline" onClick={props.onCloudOpen}>Open</Button>
            <Button type="button" size="sm" variant="outline" onClick={props.onCloudExport}>Export</Button>
            <Button type="button" size="sm" variant="outline" onClick={props.onCloudDelete}>Delete</Button>
          </div>
          <p className="winter-toolbar-note">
            If Premium lapses, cloud copies stay readable. You can still open, export and delete them.
            Saving new copies is the part that waits.
          </p>
        </ToolbarSection>

        <ToolbarSection label="Exported legend" hint={layer ? layer.name : 'No layer'}>
          {layer ? (
            <div className="winter-export-legend">
              {layer.categories.map((category) => (
                <span key={category.id} className="winter-export-legend__item">
                  <span
                    className={`winter-swatch${layer.style === 'Probabilistic' ? ' winter-swatch--prob' : ''}`}
                    style={{ backgroundColor: category.color }}
                    aria-hidden="true"
                  />
                  {category.label} · {formatCategoryRange(layer, category, state.units)}
                </span>
              ))}
            </div>
          ) : (
            <p className="winter-toolbar-note">Add a layer and its categories will build the legend here.</p>
          )}
          <div className="winter-tool-actions winter-tool-actions--prototype">
            <Button type="button" size="sm" variant="ghost" onClick={props.onLoadExample}>Load example storm</Button>
            <Button type="button" size="sm" variant="ghost" onClick={props.onClearLocal}>Clear local data, first visit</Button>
          </div>
        </ToolbarSection>
      </div>
    </div>
  );
};

/** Tabbed Winter toolbar rendered under the map, in the integrated toolbar footprint. */
export const WinterToolbar: React.FC<WinterToolbarProps> = (props) => {
  const [activeTab, setActiveTab] = useState<ToolbarTab>('draw');
  const activeWin = findWindow(props.state, props.state.activeWindowId);
  const layer = findLayer(props.state, props.state.selectedLayerId);

  return (
    <div className="tabbed-integrated-toolbar winter-toolbar">
      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as ToolbarTab)} className="flex h-full flex-col">
        <div className="tabbed-integrated-toolbar__header px-3 pt-3 lg:px-4">
          <div className="mb-[0px] flex flex-wrap items-end justify-between gap-3">
            <TabsList className="tabbed-integrated-toolbar__tabs-list relative z-10 mb-[-1px] h-auto gap-1 bg-transparent p-0" aria-label="Winter toolbar sections">
              <TabsTrigger value="draw" className="tabbed-integrated-toolbar__trigger gap-2 rounded-t-xl rounded-b-none border border-transparent bg-transparent px-3 py-1.5 text-xs font-semibold shadow-none sm:text-sm">
                <PenTool className="h-4 w-4" /> Draw
              </TabsTrigger>
              <TabsTrigger value="windows" className="tabbed-integrated-toolbar__trigger gap-2 rounded-t-xl rounded-b-none border border-transparent bg-transparent px-3 py-1.5 text-xs font-semibold shadow-none sm:text-sm">
                <CalendarRange className="h-4 w-4" /> Windows
              </TabsTrigger>
              <TabsTrigger value="layers" className="tabbed-integrated-toolbar__trigger gap-2 rounded-t-xl rounded-b-none border border-transparent bg-transparent px-3 py-1.5 text-xs font-semibold shadow-none sm:text-sm">
                <Layers className="h-4 w-4" /> Layers
              </TabsTrigger>
              <TabsTrigger value="tools" className="tabbed-integrated-toolbar__trigger gap-2 rounded-t-xl rounded-b-none border border-transparent bg-transparent px-3 py-1.5 text-xs font-semibold shadow-none sm:text-sm">
                <Wrench className="h-4 w-4" /> Tools
              </TabsTrigger>
            </TabsList>
            <div className="tabbed-integrated-toolbar__status-bar flex min-w-0 items-center gap-2 text-xs font-semibold text-muted-foreground">
              <span className="tabbed-integrated-toolbar__context-label text-[10px] font-bold uppercase tracking-[0.18em]">
                Context<span className="sr-only">: </span>
              </span>
              <span className="tabbed-integrated-toolbar__context-value text-foreground">
                {activeWin ? activeWin.name : 'No window'}
              </span>
              <span className="tabbed-integrated-toolbar__context-separator" aria-hidden="true"> · </span>
              <span className="tabbed-integrated-toolbar__context-value text-foreground">
                {layer ? layer.name : 'No layer'}
              </span>
            </div>
          </div>
        </div>
        <div className="tabbed-integrated-toolbar__tray winter-toolbar__tray min-h-0 flex-1 overflow-hidden bg-background px-3 py-2 lg:px-4">
          <TabsContent value="draw" className="tabbed-integrated-toolbar__panel mt-0 h-full">
            <DrawPanel {...props} />
          </TabsContent>
          <TabsContent value="windows" className="tabbed-integrated-toolbar__panel mt-0 h-full">
            <WindowsPanel {...props} />
          </TabsContent>
          <TabsContent value="layers" className="tabbed-integrated-toolbar__panel mt-0 h-full">
            <LayersPanel {...props} />
          </TabsContent>
          <TabsContent value="tools" className="tabbed-integrated-toolbar__panel mt-0 h-full">
            <ToolsPanel {...props} />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
};
