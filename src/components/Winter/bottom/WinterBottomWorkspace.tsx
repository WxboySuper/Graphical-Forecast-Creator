/** Winter's bottom-tab layout. Forecast state and map behavior come from core. */
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import type OLMap from 'ol/Map';
import type { Polygon } from 'geojson';
import { Download, Map as MapIcon, MessageSquareText, Save, Timer } from 'lucide-react';
import { useAppLayout } from '../../Layout';
import UnofficialBadge from '../../Map/UnofficialBadge';
import { Button } from '../../ui/button';
import { WinterToolbar } from '../core/WinterToolbar';
import { WinterLegend } from '../core/WinterLegend';
import { WinterCompare } from '../core/WinterCompare';
import { WinterExportDialog, WinterSaveDialog } from '../core/WinterDialogs';
import { centerBoxPolygon } from '../core/mapBox';
import { useWinterForecast } from '../core/useWinterForecast';
import { trackEvent } from '../../../lib/telemetry/events';
import { downloadJsonExport } from '../core/winterExport';
import {
  createBlankDoc,
  createExampleDoc,
  getActiveLayer,
  isEmptyDoc,
  newId,
  sanitizeWinterDoc,
} from '../core/winterModel';
import type {
  WinterArea,
  WinterCloudState,
  WinterForecastDoc,
  WinterNotify,
  WinterTimelineEntry,
  WinterTool,
  WinterWindow,
} from '../core/winterTypes';
import { WindowsPanel, type NewWindowInput } from '../sidebar/panels/WindowsPanel';
import { LayersPanel } from '../sidebar/panels/LayersPanel';
import { CategoriesSection } from '../sidebar/panels/CategoriesSection';
import { TimelinePanel, type NewTimelineInput } from '../sidebar/panels/TimelinePanel';
import { DiscussionPanel } from '../sidebar/panels/DiscussionPanel';
import { AreasPanel } from '../sidebar/panels/AreasPanel';
import '../core/Winter.css';
import './WinterBottomWorkspace.css';

const WinterMap = lazy(() => import('../core/WinterMap').then((module) => ({ default: module.WinterMap })));
type Surface = 'map' | 'discussion' | 'timeline';
type BottomTab = 'draw' | 'windows' | 'layers' | 'categories' | 'areas';
const SURFACES: Array<{ id: Surface; label: string; icon: React.ReactNode }> = [
  { id: 'map', label: 'Map', icon: <MapIcon aria-hidden="true" /> },
  { id: 'discussion', label: 'Discussion', icon: <MessageSquareText aria-hidden="true" /> },
  { id: 'timeline', label: 'Timeline', icon: <Timer aria-hidden="true" /> },
];
const BOTTOM_TABS: Array<{ id: BottomTab; label: string }> = [
  { id: 'draw', label: 'Draw' },
  { id: 'windows', label: 'Windows' },
  { id: 'layers', label: 'Layers' },
  { id: 'categories', label: 'Categories' },
  { id: 'areas', label: 'Areas' },
];

const cloneDoc = (doc: WinterForecastDoc): WinterForecastDoc => JSON.parse(JSON.stringify(doc)) as WinterForecastDoc;

export interface WinterBottomWorkspaceProps {
  userId?: string | null;
  authReady?: boolean;
}

export const WinterBottomWorkspace: React.FC<WinterBottomWorkspaceProps> = ({ userId = null, authReady = true }) => {
  const { addToast } = useAppLayout();
  const notify = useCallback<WinterNotify>((message, type = 'info') => addToast(message, type), [addToast]);
  const controller = useWinterForecast(userId, authReady);
  const {
    doc, updateDoc, commitAreas, replaceDoc, undo, redo, canUndo, canRedo,
    tool, setTool, selectedAreaId, selectArea, setActiveWindowId, setActiveLayerId,
  } = controller;
  const [surface, setSurface] = useState<Surface>('map');
  const [bottomTab, setBottomTab] = useState<BottomTab>('draw');
  const [compareOpen, setCompareOpen] = useState(false);
  const [windowFormRequestKey, setWindowFormRequestKey] = useState(0);
  const [map, setMap] = useState<OLMap | null>(null);
  const [cloudState, setCloudState] = useState<WinterCloudState>({ plan: 'active', lastCloudSave: 'Today, 2:10 PM', copyExists: true });
  const [cloudSnapshot, setCloudSnapshot] = useState<WinterForecastDoc>(() => createExampleDoc());
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);

  const empty = useMemo(() => isEmptyDoc(doc), [doc]);
  const activeLayer = getActiveLayer(doc);
  const canDraw = Boolean(doc.activeWindowId && activeLayer);

  useEffect(() => {
    trackEvent('winter_workspace_opened', 'winter');
    trackEvent('winter_layout_used', 'bottom');
  }, []);

  const handleSelectArea = useCallback((id: string | null) => selectArea(id), [selectArea]);
  const handleAreaDrawn = useCallback((polygon: Polygon) => {
    const windowId = doc.activeWindowId;
    const layer = getActiveLayer(doc);
    if (!windowId || !layer) {
      notify('Create a time window and layer first.', 'warning');
      setTool('select');
      return;
    }
    const categoryId = layer.activeCategoryId ?? layer.categories[0]?.id ?? null;
    const id = newId('p');
    const area: WinterArea = { id, windowId, layerId: layer.id, categoryId, geometry: polygon };
    commitAreas((areas) => [...areas, area]);
    selectArea(id);
    setTool('select');
    trackEvent('winter_area_drawn', 'draw');
    const category = layer.categories.find((item) => item.id === categoryId);
    notify(category ? `Area added to ${layer.name} as ${category.label}` : `Area added to ${layer.name}`, 'success');
  }, [commitAreas, doc, notify, selectArea, setTool]);
  const handleAreaModified = useCallback((id: string, polygon: Polygon) => {
    commitAreas((areas) => areas.map((area) => (area.id === id ? { ...area, geometry: polygon } : area)));
  }, [commitAreas]);
  const handleDeleteSelectedArea = useCallback(() => {
    if (!selectedAreaId) return;
    if (commitAreas((areas) => areas.filter((area) => area.id !== selectedAreaId))) {
      selectArea(null);
      notify('Area removed. Undo is available.', 'info');
    }
  }, [commitAreas, notify, selectArea, selectedAreaId]);
  const handleDrawTool = useCallback(() => {
    if (!doc.activeWindowId || !activeLayer) {
      notify('Create a time window and layer first.', 'warning');
      setBottomTab(!doc.activeWindowId ? 'windows' : 'layers');
      return;
    }
    if (!activeLayer.visible) updateDoc((previous) => ({
      ...previous,
      layers: previous.layers.map((item) => (item.id === activeLayer.id ? { ...item, visible: true } : item)),
    }));
    setTool('draw');
  }, [activeLayer, doc.activeWindowId, notify, setTool, updateDoc]);
  const handleAddBox = useCallback(() => {
    const windowId = doc.activeWindowId;
    const layer = getActiveLayer(doc);
    if (!windowId || !layer) {
      notify('Create a time window and layer first.', 'warning');
      return;
    }
    if (!map) {
      notify('Map is still loading. Try again in a moment.', 'warning');
      return;
    }
    const polygon = centerBoxPolygon(map);
    if (!polygon) return;
    if (!layer.visible) updateDoc((previous) => ({
      ...previous,
      layers: previous.layers.map((item) => (item.id === layer.id ? { ...item, visible: true } : item)),
    }));
    const categoryId = layer.activeCategoryId ?? layer.categories[0]?.id ?? null;
    const id = newId('p');
    commitAreas((areas) => [...areas, { id, windowId, layerId: layer.id, categoryId, geometry: polygon }]);
    selectArea(id);
    trackEvent('winter_area_drawn', 'box');
    notify('Area added at the center of the view', 'success');
  }, [commitAreas, doc, map, notify, selectArea, updateDoc]);
  const handleSelectWindow = useCallback((id: string) => {
    setCompareOpen(false);
    setActiveWindowId(id);
    selectArea(null);
  }, [selectArea, setActiveWindowId]);
  const handleAddWindow = useCallback((input: NewWindowInput) => {
    const nextWindow: WinterWindow = { id: newId('w'), ...input };
    updateDoc((previous) => ({ ...previous, windows: [...previous.windows, nextWindow], activeWindowId: nextWindow.id }));
    setCompareOpen(false);
    selectArea(null);
    setTool('select');
    trackEvent('winter_window_created', nextWindow.type);
    notify(`Created window "${nextWindow.name}"`, 'success');
  }, [notify, selectArea, setTool, updateDoc]);
  const handleAddTimelineEntry = useCallback((input: NewTimelineInput) => {
    const entry: WinterTimelineEntry = { id: newId('t'), ...input };
    updateDoc((previous) => ({ ...previous, timeline: [...previous.timeline, entry] }));
    notify('Timeline entry added', 'success');
  }, [notify, updateDoc]);
  const handleDiscussionChange = useCallback((html: string) => {
    updateDoc((previous) => (previous.discussion === html ? previous : { ...previous, discussion: html }));
  }, [updateDoc]);
  const handleUpdateAreaCategory = useCallback((areaId: string, categoryId: string | null) => {
    commitAreas((areas) => areas.map((area) => (area.id === areaId ? { ...area, categoryId } : area)), `${areaId}:category`);
  }, [commitAreas]);
  const handleLoadSample = useCallback(() => {
    replaceDoc(createExampleDoc());
    setCompareOpen(false);
    setSurface('map');
    setBottomTab('draw');
    setSaveDialogOpen(false);
    trackEvent('winter_sample_loaded', 'winter');
    notify('Loaded the sample storm', 'success');
  }, [notify, replaceDoc]);
  const handleNewBlank = useCallback(() => {
    replaceDoc(createBlankDoc());
    setCompareOpen(false);
    setSurface('map');
    setBottomTab('windows');
    setSaveDialogOpen(false);
    notify('Blank forecast started. Create a window, then add a layer.', 'info');
  }, [notify, replaceDoc]);
  const handleSaveToCloud = useCallback(() => {
    const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    setCloudSnapshot(cloneDoc(doc));
    setCloudState((previous) => ({ ...previous, plan: 'active', copyExists: true, lastCloudSave: `Just now (${time})` }));
    notify('Saved to the cloud', 'success');
  }, [doc, notify]);
  const handleOpenCloudCopy = useCallback(() => {
    replaceDoc(cloneDoc(cloudSnapshot));
    setCompareOpen(false);
    notify('Opened the cloud copy', 'success');
  }, [cloudSnapshot, notify, replaceDoc]);
  const handleDeleteCloudCopy = useCallback(() => {
    setCloudState((previous) => ({ ...previous, copyExists: false }));
    notify('Cloud copy deleted. Your local forecast is untouched.', 'info');
  }, [notify]);
  const handleExportJson = useCallback(() => {
    downloadJsonExport(doc);
    trackEvent('winter_exported', 'json');
    notify('Exported winter-forecast.json (unofficial forecast notice included)', 'success');
  }, [doc, notify]);
  const handleImportJsonText = useCallback((text: string) => {
    try {
      const sanitized = sanitizeWinterDoc(JSON.parse(text) as unknown);
      if (!sanitized) throw new Error('Invalid Winter document');
      replaceDoc(sanitized);
      setCompareOpen(false);
      notify('Imported forecast JSON', 'success');
    } catch {
      notify('Could not import that file. Choose a Winter forecast JSON export.', 'error');
    }
  }, [notify, replaceDoc]);

  const openWindowFromTimeline = (id: string): void => {
    handleSelectWindow(id);
    setSurface('map');
    setBottomTab('windows');
  };

  return (
    <div className="winter-workspace winter-bottom" data-testid="winter-bottom-workspace">
      <header className="winter-bottom__header">
        <div className="winter-bottom__brand"><span className="winter-bottom__mark" aria-hidden="true">❄</span><span>Winter</span></div>
        <nav className="winter-bottom__surfaces" aria-label="Winter surfaces" role="tablist">
          {SURFACES.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={surface === item.id} onClick={() => setSurface(item.id)}>
              {item.icon}<span>{item.label}</span>
            </button>
          ))}
        </nav>
        <span className={`winter-bottom__save-state winter-autosave${controller.saveStatus === 'saving' ? ' is-saving' : ''}`} role="status">
          <span className="winter-autosave__dot" aria-hidden="true" />
          {controller.saveStatus === 'saving' ? 'Saving' : controller.saveStatus === 'error' ? 'Save failed' : `Saved locally${controller.lastSaved ? ` · ${controller.lastSaved.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}`}
        </span>
        <div className="winter-bottom__actions">
          <Button type="button" variant="outline" size="sm" onClick={() => setSaveDialogOpen(true)}><Save aria-hidden="true" /> <span>Save / JSON</span></Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setExportDialogOpen(true)}><Download aria-hidden="true" /> <span>Export</span></Button>
        </div>
      </header>

      <main className="winter-bottom__main">
        {surface === 'map' ? (
          <>
            <section className="winter-bottom__map" aria-label="Winter forecast map">
              {!compareOpen ? (
                <>
                  <Suspense fallback={<div className="winter-map winter-map--loading" role="status">Loading map…</div>}>
                    <WinterMap doc={doc} activeWindowId={doc.activeWindowId} selectedAreaId={selectedAreaId} tool={tool}
                      onSelectArea={handleSelectArea} onAreaDrawn={handleAreaDrawn} onAreaModified={handleAreaModified} onMapReady={setMap} />
                  </Suspense>
                  <WinterToolbar tool={tool} canDraw={canDraw} canUndo={canUndo} canRedo={canRedo} canDelete={Boolean(selectedAreaId)}
                    onSelectTool={() => setTool('select')} onDrawTool={handleDrawTool} onAddBox={handleAddBox}
                    onUndo={undo} onRedo={redo} onDelete={handleDeleteSelectedArea} />
                  <WinterLegend doc={doc} />
                </>
              ) : (
                <WinterCompare doc={doc} onOpenWindow={(id) => { setCompareOpen(false); handleSelectWindow(id); }} onExit={() => setCompareOpen(false)} />
              )}
              <div className="winter-unofficial"><UnofficialBadge /></div>
              {empty && !compareOpen ? (
                <div className="winter-empty-overlay">
                  <section className="winter-empty-card" aria-labelledby="winter-bottom-empty-title">
                    <span className="winter-empty-card__eyebrow">Winter workspace</span>
                    <h1 id="winter-bottom-empty-title">Forecast snow and ice your way</h1>
                    <p>Winter is a canvas for your own snow and ice calls. Name a time window, add the layers you want, and draw.</p>
                    <div className="winter-empty-card__actions">
                      <Button type="button" onClick={() => { setBottomTab('windows'); setWindowFormRequestKey((key) => key + 1); }}>Start a forecast</Button>
                      <Button type="button" variant="outline" onClick={handleLoadSample}>Load the sample storm</Button>
                    </div>
                    <p className="winter-empty-card__meta">Autosaves on this device. Export JSON or a map image with a legend whenever you want.</p>
                  </section>
                </div>
              ) : null}
            </section>
            <section className="winter-bottom__dock" aria-label="Winter drawing and forecast controls">
              <div className="winter-bottom__tabs" role="tablist" aria-label="Map controls">
                {BOTTOM_TABS.map((item) => <button key={item.id} role="tab" type="button" aria-selected={bottomTab === item.id} onClick={() => setBottomTab(item.id)}>{item.label}</button>)}
              </div>
              <div className="winter-bottom__panel" role="tabpanel" aria-label={`${BOTTOM_TABS.find((item) => item.id === bottomTab)?.label} controls`}>
                {bottomTab === 'draw' ? (
                  <div className="winter-bottom__draw-panel">
                    <div><p className="winter-section__title">Drawing choices</p><p className="winter-section__hint">Choose the layer and category used for the next area.</p></div>
                    <label className="winter-field"><span>Layer</span><select aria-label="Drawing layer" value={doc.activeLayerId ?? ''} onChange={(event) => setActiveLayerId(event.target.value)}>
                      <option value="">Choose a layer</option>{doc.layers.map((layer) => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
                    </select></label>
                    <label className="winter-field"><span>Category</span><select aria-label="Drawing category" value={activeLayer?.activeCategoryId ?? ''} disabled={!activeLayer} onChange={(event) => updateDoc((previous) => ({
                      ...previous, layers: previous.layers.map((layer) => (layer.id === activeLayer?.id ? { ...layer, activeCategoryId: event.target.value || null } : layer)),
                    }))}>
                      {activeLayer?.categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
                    </select></label>
                    <span className="winter-bottom__draw-hint">{tool === 'draw' ? 'Click map points, then double-click to finish.' : 'Choose Draw polygon above to start.'}</span>
                  </div>
                ) : null}
                {bottomTab === 'windows' ? <WindowsPanel doc={doc} compareOpen={compareOpen} windowFormRequestKey={windowFormRequestKey} onToggleCompare={() => setCompareOpen((open) => !open)} onSelectWindow={handleSelectWindow} onAddWindow={handleAddWindow} /> : null}
                {bottomTab === 'layers' ? <LayersPanel doc={doc} updateDoc={updateDoc} onSelectLayer={setActiveLayerId} notify={notify} /> : null}
                {bottomTab === 'categories' ? <CategoriesSection doc={doc} updateDoc={updateDoc} notify={notify} /> : null}
                {bottomTab === 'areas' ? <AreasPanel doc={doc} tool={tool as WinterTool} selectedAreaId={selectedAreaId} onSelectArea={selectArea} onSetTool={setTool} onDeleteSelected={handleDeleteSelectedArea} onUpdateAreaCategory={handleUpdateAreaCategory} /> : null}
              </div>
            </section>
          </>
        ) : (
          <section className="winter-bottom__surface-panel" aria-label={surface === 'discussion' ? 'Winter discussion' : 'Winter timeline'}>
            {surface === 'discussion' ? <DiscussionPanel discussion={doc.discussion} resetKey={controller.discussionResetKey} onChange={handleDiscussionChange} /> : null}
            {surface === 'timeline' ? <TimelinePanel doc={doc} onAddTimelineEntry={handleAddTimelineEntry} onSelectWindow={openWindowFromTimeline} /> : null}
          </section>
        )}
      </main>

      <WinterSaveDialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen} doc={doc} updateDoc={updateDoc} saveStatus={controller.saveStatus}
        lastSaved={controller.lastSaved} cloudState={cloudState} onPlanChange={(plan) => setCloudState((previous) => ({ ...previous, plan }))}
        onSaveToCloud={handleSaveToCloud} onOpenCloudCopy={handleOpenCloudCopy} onDeleteCloudCopy={handleDeleteCloudCopy}
        onExportJson={handleExportJson} onImportJsonText={handleImportJsonText} onNewBlank={handleNewBlank} onLoadSample={handleLoadSample} notify={notify} />
      <WinterExportDialog open={exportDialogOpen} onOpenChange={setExportDialogOpen} doc={doc} notify={notify} onExported={(format) => trackEvent('winter_exported', format)} />
    </div>
  );
};

export default WinterBottomWorkspace;
