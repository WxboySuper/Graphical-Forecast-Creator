/** Presentational pieces of the bottom layout. No forecast state lives here. */
import React from 'react';
import { Download, Map as MapIcon, MessageSquareText, Save, Timer } from 'lucide-react';
import { Button } from '../../ui/button';
import { WindowsPanel, type NewWindowInput } from '../sidebar/panels/WindowsPanel';
import { LayersPanel } from '../sidebar/panels/LayersPanel';
import { CategoriesSection } from '../sidebar/panels/CategoriesSection';
import { AreasPanel } from '../sidebar/panels/AreasPanel';
import { getActiveLayer } from '../core/winterModel';
import type { WinterForecastDoc, WinterNotify, WinterTool } from '../core/winterTypes';

export type Surface = 'map' | 'discussion' | 'timeline';
export type BottomTab = 'draw' | 'windows' | 'layers' | 'categories' | 'areas';

export const SURFACES: Array<{ id: Surface; label: string; icon: React.ReactNode }> = [
  { id: 'map', label: 'Map', icon: <MapIcon aria-hidden="true" /> },
  { id: 'discussion', label: 'Discussion', icon: <MessageSquareText aria-hidden="true" /> },
  { id: 'timeline', label: 'Timeline', icon: <Timer aria-hidden="true" /> },
];
export const BOTTOM_TABS: Array<{ id: BottomTab; label: string }> = [
  { id: 'draw', label: 'Draw' },
  { id: 'windows', label: 'Windows' },
  { id: 'layers', label: 'Layers' },
  { id: 'categories', label: 'Categories' },
  { id: 'areas', label: 'Areas' },
];

type UpdateDoc = (updater: (doc: WinterForecastDoc) => WinterForecastDoc) => WinterForecastDoc;

const saveLabel = (status: string, lastSaved: Date | null): string => {
  if (status === 'saving') return 'Saving';
  if (status === 'error') return 'Save failed';
  const time = lastSaved ? ` · ${lastSaved.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '';
  return `Saved locally${time}`;
};

interface HeaderProps {
  surface: Surface;
  onSurface: (surface: Surface) => void;
  saveStatus: string;
  lastSaved: Date | null;
  onOpenSave: () => void;
  onOpenExport: () => void;
  extra?: React.ReactNode;
}

export const BottomHeader: React.FC<HeaderProps> = ({ surface, onSurface, saveStatus, lastSaved, onOpenSave, onOpenExport, extra }) => (
  <header className="winter-bottom__header">
    <div className="winter-bottom__brand"><span className="winter-bottom__mark" aria-hidden="true">❄</span><span>Winter</span></div>
    <nav className="winter-bottom__surfaces" aria-label="Winter surfaces" role="tablist">
      {SURFACES.map((item, index) => (
        <button key={item.id} id={`winter-surface-tab-${item.id}`} type="button" role="tab" aria-controls={`winter-surface-panel-${item.id}`} tabIndex={surface === item.id ? 0 : -1} aria-selected={surface === item.id}
          onKeyDown={(event) => moveTabFocus(event, index, SURFACES.length, (next) => onSurface(SURFACES[next].id))} onClick={() => onSurface(item.id)}>
          {item.icon}<span>{item.label}</span>
        </button>
      ))}
    </nav>
    <span className={`winter-bottom__save-state winter-autosave${saveStatus === 'saving' ? ' is-saving' : ''}${saveStatus === 'error' ? ' is-error' : ''}`} role="status">
      <span className="winter-autosave__dot" aria-hidden="true" />
      {saveLabel(saveStatus, lastSaved)}
    </span>
    <div className="winter-bottom__actions">
      {extra}
      <Button type="button" variant="outline" size="sm" aria-label="Save / JSON" onClick={onOpenSave}><Save aria-hidden="true" /> <span>Save / JSON</span></Button>
      <Button type="button" variant="outline" size="sm" aria-label="Export" onClick={onOpenExport}><Download aria-hidden="true" /> <span>Export</span></Button>
    </div>
  </header>
);

export const EmptyOverlay: React.FC<{ onStart: () => void; onSample: () => void }> = ({ onStart, onSample }) => (
  <div className="winter-empty-overlay">
    <section className="winter-empty-card" aria-labelledby="winter-bottom-empty-title">
      <span className="winter-empty-card__eyebrow">Winter workspace</span>
      <h1 id="winter-bottom-empty-title">Forecast snow and ice your way</h1>
      <p>Winter is a canvas for your own snow and ice calls. Name a time window, add the layers you want, and draw.</p>
      <div className="winter-empty-card__actions">
        <Button type="button" onClick={onStart}>Start a forecast</Button>
        <Button type="button" variant="outline" onClick={onSample}>Load the sample storm</Button>
      </div>
      <p className="winter-empty-card__meta">Autosaves on this device. Export JSON or a map image with a legend whenever you want.</p>
    </section>
  </div>
);

interface DrawProps {
  doc: WinterForecastDoc;
  tool: WinterTool;
  updateDoc: UpdateDoc;
  onSelectLayer: (id: string | null) => void;
}

const DrawPanel: React.FC<DrawProps> = ({ doc, tool, updateDoc, onSelectLayer }) => {
  const activeLayer = getActiveLayer(doc);
  const setCategory = (value: string): void => {
    updateDoc((previous) => ({
      ...previous,
      layers: previous.layers.map((layer) => (layer.id === activeLayer?.id ? { ...layer, activeCategoryId: value || null } : layer)),
    }));
  };
  return (
    <div className="winter-bottom__draw-panel">
      <div><p className="winter-section__title">Drawing choices</p><p className="winter-section__hint">Choose the layer and category used for the next area.</p></div>
      <label className="winter-field"><span>Layer</span>
        <select aria-label="Drawing layer" value={doc.activeLayerId ?? ''} onChange={(event) => onSelectLayer(event.target.value || null)}>
          <option value="">Choose a layer</option>
          {doc.layers.map((layer) => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
        </select>
      </label>
      <label className="winter-field"><span>Category</span>
        <select aria-label="Drawing category" value={activeLayer?.activeCategoryId ?? ''} disabled={!activeLayer} onChange={(event) => setCategory(event.target.value)}>
          {activeLayer?.categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
        </select>
      </label>
      <span className="winter-bottom__draw-hint">{tool === 'draw' ? 'Click map points, then double-click to finish.' : 'Choose Draw polygon above to start.'}</span>
    </div>
  );
};

export interface DockProps {
  hidden?: boolean;
  doc: WinterForecastDoc;
  tab: BottomTab;
  onTab: (tab: BottomTab) => void;
  tool: WinterTool;
  updateDoc: UpdateDoc;
  notify: WinterNotify;
  compareOpen: boolean;
  windowFormRequestKey: number;
  selectedAreaId: string | null;
  onToggleCompare: () => void;
  onSelectWindow: (id: string) => void;
  onAddWindow: (input: NewWindowInput) => void;
  onSelectLayer: (id: string | null) => void;
  onSelectArea: (id: string | null) => void;
  onSetTool: (tool: WinterTool) => void;
  onDeleteSelected: () => void;
  onUpdateAreaCategory: (areaId: string, categoryId: string | null) => void;
  onUpdateAreaThreshold: (areaId: string, threshold: number | null) => void;
}

const DockPanel: React.FC<DockProps> = (props) => {
  const { doc, tab, tool, updateDoc, notify } = props;
  switch (tab) {
    case 'draw': return <DrawPanel doc={doc} tool={tool} updateDoc={updateDoc} onSelectLayer={props.onSelectLayer} />;
    case 'windows': return <WindowsPanel doc={doc} compareOpen={props.compareOpen} windowFormRequestKey={props.windowFormRequestKey} onToggleCompare={props.onToggleCompare} onSelectWindow={props.onSelectWindow} onAddWindow={props.onAddWindow} />;
    case 'layers': return <LayersPanel doc={doc} updateDoc={updateDoc} onSelectLayer={props.onSelectLayer} notify={notify} />;
    case 'categories': return <CategoriesSection key={doc.amountUnit} doc={doc} updateDoc={updateDoc} notify={notify} />;
    default: return <AreasPanel doc={doc} tool={tool} selectedAreaId={props.selectedAreaId} onSelectArea={props.onSelectArea} onSetTool={props.onSetTool} onDeleteSelected={props.onDeleteSelected} onUpdateAreaCategory={props.onUpdateAreaCategory} onUpdateAreaThreshold={props.onUpdateAreaThreshold} />;
  }
};

export const BottomDock: React.FC<DockProps> = (props) => (
  <section className="winter-bottom__dock" aria-label="Winter drawing and forecast controls" hidden={props.hidden}>
    <div className="winter-bottom__tabs" role="tablist" aria-label="Map controls">
      {BOTTOM_TABS.map((item, index) => (
        <button key={item.id} id={`winter-control-tab-${item.id}`} role="tab" type="button" aria-controls={`winter-control-panel-${item.id}`} tabIndex={props.tab === item.id ? 0 : -1} aria-selected={props.tab === item.id}
          onKeyDown={(event) => moveTabFocus(event, index, BOTTOM_TABS.length, (next) => props.onTab(BOTTOM_TABS[next].id))} onClick={() => props.onTab(item.id)}>{item.label}</button>
      ))}
    </div>
    {BOTTOM_TABS.map((item) => <div key={item.id} id={`winter-control-panel-${item.id}`} className="winter-bottom__panel" role="tabpanel" aria-labelledby={`winter-control-tab-${item.id}`} hidden={props.tab !== item.id}>
      <DockPanel {...props} tab={item.id} />
    </div>)}
  </section>
);

function moveTabFocus(event: React.KeyboardEvent<HTMLButtonElement>, index: number, count: number, select: (next: number) => void): void {
  let next = index;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % count;
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + count) % count;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = count - 1;
  else return;
  event.preventDefault();
  select(next);
  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
}

