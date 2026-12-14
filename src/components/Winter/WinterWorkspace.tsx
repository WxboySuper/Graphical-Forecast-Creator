/**
 * Winter forecast workspace: a full-bleed OpenLayers map (the shared GFC map
 * stack) with a collapsible rail of tabs for time windows and the storm
 * timeline, layers and custom categories, drawn areas, the inline discussion,
 * and local file/export actions. Everything is local fake data and local state.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type OLMap from 'ol/Map';
import type { Polygon } from 'geojson';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useAppLayout } from '../Layout';
import { Button } from '../ui/button';
import UnofficialBadge from '../Map/UnofficialBadge';
import { WinterMap, centerBoxPolygon } from './WinterMap';
import { WinterToolbar } from './WinterToolbar';
import { WinterLegend } from './WinterLegend';
import { WinterCompare } from './WinterCompare';
import { WinterRail, type WinterRailTab } from './WinterRail';
import { WinterCloudDialog, WinterExportDialog } from './WinterDialogs';
import { useWinterForecast } from './useWinterForecast';
import type { WinterNotify } from './panels/LayersPanel';
import type { NewTimelineInput, NewWindowInput } from './panels/WindowsPanel';
import { trackEvent } from '../../lib/telemetry/events';
import {
  buildJsonExport,
  createBlankDoc,
  createExampleDoc,
  downloadBlob,
  getActiveLayer,
  getActiveWindow,
  isEmptyDoc,
  newId,
} from './winterModel';
import type {
  WinterArea,
  WinterCloudState,
  WinterForecastDoc,
  WinterTimelineEntry,
  WinterWindow,
} from './winterTypes';
import './Winter.css';

const cloneDoc = (doc: WinterForecastDoc): WinterForecastDoc => JSON.parse(JSON.stringify(doc)) as WinterForecastDoc;

export const WinterWorkspace: React.FC = () => {
  const { addToast } = useAppLayout();
  const notify = useCallback<WinterNotify>((message, type = 'info') => {
    addToast(message, type);
  }, [addToast]);

  const controller = useWinterForecast();
  const {
    doc,
    updateDoc,
    commitAreas,
    replaceDoc,
    undo,
    redo,
    canUndo,
    canRedo,
    tool,
    setTool,
    selectedAreaId,
    selectArea,
    setActiveWindowId,
    setActiveLayerId,
  } = controller;

  const [railOpen, setRailOpen] = useState(true);
  const [railTab, setRailTab] = useState<WinterRailTab>('windows');
  const [compareOpen, setCompareOpen] = useState(false);
  const [windowFormRequestKey, setWindowFormRequestKey] = useState(0);
  const [map, setMap] = useState<OLMap | null>(null);

  const [cloudState, setCloudState] = useState<WinterCloudState>({
    plan: 'active',
    lastCloudSave: 'Today, 2:10 PM',
    copyExists: true,
  });
  const [cloudSnapshot, setCloudSnapshot] = useState<WinterForecastDoc>(() => createExampleDoc());
  const [cloudDialogOpen, setCloudDialogOpen] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);

  const empty = useMemo(() => isEmptyDoc(doc), [doc]);
  const activeWindow = getActiveWindow(doc);
  const activeLayer = getActiveLayer(doc);
  const canDraw = Boolean(activeWindow && activeLayer);

  useEffect(() => {
    trackEvent('winter_workspace_opened', 'winter');
  }, []);

  // Picking an area on the map brings up its editor, like the Mesoscale workspace.
  useEffect(() => {
    if (!selectedAreaId) return;
    setRailTab('areas');
    setRailOpen(true);
  }, [selectedAreaId]);

  const handleSelectArea = useCallback((id: string | null) => {
    selectArea(id);
  }, [selectArea]);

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
    const category = layer.categories.find((item) => item.id === categoryId);
    notify(category ? `Area added to ${layer.name} as ${category.label}` : `Area added to ${layer.name}`, 'success');
  }, [commitAreas, doc, notify, selectArea, setTool]);

  const handleAreaModified = useCallback((id: string, polygon: Polygon) => {
    commitAreas((areas) => areas.map((area) => (area.id === id ? { ...area, geometry: polygon } : area)));
  }, [commitAreas]);

  const handleDeleteSelectedArea = useCallback(() => {
    if (!selectedAreaId) return;
    const removed = commitAreas((areas) => areas.filter((area) => area.id !== selectedAreaId));
    if (removed) {
      selectArea(null);
      notify('Area removed. Undo is available.', 'info');
    }
  }, [commitAreas, notify, selectArea, selectedAreaId]);

  const handleSelectTool = useCallback(() => setTool('select'), [setTool]);

  const handleDrawTool = useCallback(() => {
    if (!doc.activeWindowId) {
      notify('Create a time window first.', 'warning');
      setRailTab('windows');
      setRailOpen(true);
      return;
    }
    const layer = getActiveLayer(doc);
    if (!layer) {
      notify('Add a layer first.', 'warning');
      setRailTab('layers');
      setRailOpen(true);
      return;
    }
    if (!layer.visible) {
      updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.map((item) => (item.id === layer.id ? { ...item, visible: true } : item)),
      }));
    }
    setTool('draw');
  }, [doc, notify, setTool, updateDoc]);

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
    if (!layer.visible) {
      updateDoc((previous) => ({
        ...previous,
        layers: previous.layers.map((item) => (item.id === layer.id ? { ...item, visible: true } : item)),
      }));
    }
    const categoryId = layer.activeCategoryId ?? layer.categories[0]?.id ?? null;
    const id = newId('p');
    const area: WinterArea = { id, windowId, layerId: layer.id, categoryId, geometry: polygon };
    commitAreas((areas) => [...areas, area]);
    selectArea(id);
    notify(categoryId ? 'Area added at the center of the view' : 'Area added at the center of the view. Add a category to color it.', 'success');
  }, [commitAreas, doc, map, notify, selectArea, updateDoc]);

  const handleSelectWindow = useCallback((id: string) => {
    setCompareOpen(false);
    setActiveWindowId(id);
    selectArea(null);
  }, [selectArea, setActiveWindowId]);

  const handleAddWindow = useCallback((input: NewWindowInput) => {
    const window: WinterWindow = {
      id: newId('w'),
      name: input.name,
      type: input.type,
      starts: input.starts,
      ends: input.ends,
    };
    updateDoc((previous) => ({
      ...previous,
      windows: [...previous.windows, window],
      activeWindowId: window.id,
    }));
    setCompareOpen(false);
    selectArea(null);
    setTool('select');
    notify(`Created window "${window.name}"`, 'success');
  }, [notify, selectArea, setTool, updateDoc]);

  const handleAddTimelineEntry = useCallback((input: NewTimelineInput) => {
    const entry: WinterTimelineEntry = {
      id: newId('t'),
      time: input.time,
      title: input.title,
      note: input.note,
      windowId: input.windowId,
    };
    updateDoc((previous) => ({
      ...previous,
      timeline: [...previous.timeline, entry],
    }));
    notify('Timeline entry added', 'success');
  }, [notify, updateDoc]);

  const handleSelectLayer = useCallback((id: string) => {
    setActiveLayerId(id);
  }, [setActiveLayerId]);

  const handleUpdateAreaCategory = useCallback((areaId: string, categoryId: string | null) => {
    commitAreas(
      (areas) => areas.map((area) => (area.id === areaId ? { ...area, categoryId } : area)),
      `${areaId}:category`,
    );
  }, [commitAreas]);

  const handleDiscussionChange = useCallback((html: string) => {
    updateDoc((previous) => (previous.discussion === html ? previous : { ...previous, discussion: html }));
  }, [updateDoc]);

  const handleNewBlank = useCallback(() => {
    replaceDoc(createBlankDoc());
    setCompareOpen(false);
    setRailTab('windows');
    setRailOpen(true);
    notify('Blank forecast started. Create a window, then add a layer.', 'info');
  }, [notify, replaceDoc]);

  const handleLoadExample = useCallback(() => {
    replaceDoc(createExampleDoc());
    setCompareOpen(false);
    setRailTab('windows');
    setRailOpen(true);
    notify('Loaded the example winter forecast', 'success');
  }, [notify, replaceDoc]);

  const handleCreateFirstWindow = useCallback(() => {
    setRailTab('windows');
    setRailOpen(true);
    setWindowFormRequestKey((key) => key + 1);
  }, []);

  const handleOpenCloudCopy = useCallback(() => {
    replaceDoc(cloneDoc(cloudSnapshot));
    setCompareOpen(false);
    notify('Opened the cloud copy', 'success');
  }, [cloudSnapshot, notify, replaceDoc]);

  const handleSaveToCloud = useCallback(() => {
    const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    setCloudSnapshot(cloneDoc(doc));
    setCloudState((previous) => ({
      ...previous,
      plan: 'active',
      copyExists: true,
      lastCloudSave: `Just now (${time})`,
    }));
    notify('Saved to the cloud', 'success');
  }, [doc, notify]);

  const handleDeleteCloudCopy = useCallback(() => {
    setCloudState((previous) => ({ ...previous, copyExists: false }));
    notify('Cloud copy deleted. Your local forecast is untouched.', 'info');
  }, [notify]);

  const handleExportJsonForCloud = useCallback(() => {
    downloadBlob('winter-forecast.json', new Blob([JSON.stringify(buildJsonExport(doc), null, 2)], { type: 'application/json' }));
  }, [doc]);

  const handlePlanChange = useCallback((plan: WinterCloudState['plan']) => {
    setCloudState((previous) => ({ ...previous, plan }));
  }, []);

  const handleOpenWindowFromCompare = useCallback((windowId: string) => {
    setCompareOpen(false);
    setActiveWindowId(windowId);
    selectArea(null);
  }, [selectArea, setActiveWindowId]);

  const handleUndo = useCallback(() => {
    undo();
  }, [undo]);
  const handleRedo = useCallback(() => {
    redo();
  }, [redo]);

  return (
    <div className={`winter-workspace${railOpen ? '' : ' is-rail-closed'}`} data-testid="winter-workspace">
      <aside id="winter-rail" className="winter-rail" aria-label="Winter tools" hidden={!railOpen}>
        <WinterRail
          controller={controller}
          tab={railTab}
          onTabChange={setRailTab}
          compareOpen={compareOpen}
          windowFormRequestKey={windowFormRequestKey}
          cloudState={cloudState}
          notify={notify}
          onToggleCompare={() => setCompareOpen((open) => !open)}
          onSelectWindow={handleSelectWindow}
          onAddWindow={handleAddWindow}
          onAddTimelineEntry={handleAddTimelineEntry}
          onSelectLayer={handleSelectLayer}
          onDeleteSelectedArea={handleDeleteSelectedArea}
          onUpdateAreaCategory={handleUpdateAreaCategory}
          onDiscussionChange={handleDiscussionChange}
          onOpenCloud={() => setCloudDialogOpen(true)}
          onOpenExport={() => setExportDialogOpen(true)}
          onNewBlank={handleNewBlank}
          onLoadExample={handleLoadExample}
        />
      </aside>

      <div className="winter-stage">
        <WinterMap
          doc={doc}
          activeWindowId={doc.activeWindowId}
          selectedAreaId={selectedAreaId}
          tool={tool}
          onSelectArea={handleSelectArea}
          onAreaDrawn={handleAreaDrawn}
          onAreaModified={handleAreaModified}
          onMapReady={setMap}
        />

        {!compareOpen ? (
          <>
            <WinterToolbar
              tool={tool}
              canDraw={canDraw}
              canUndo={canUndo}
              canRedo={canRedo}
              canDelete={Boolean(selectedAreaId)}
              onSelectTool={handleSelectTool}
              onDrawTool={handleDrawTool}
              onAddBox={handleAddBox}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onDelete={handleDeleteSelectedArea}
            />
            <WinterLegend doc={doc} />
          </>
        ) : null}

        <button
          type="button"
          className="winter-rail-toggle"
          aria-expanded={railOpen}
          aria-controls="winter-rail"
          onClick={() => setRailOpen((open) => !open)}
        >
          {railOpen ? <PanelLeftClose aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
          <span>{railOpen ? 'Hide tools' : 'Tools'}</span>
        </button>

        {!compareOpen ? (
          <div className="winter-unofficial"><UnofficialBadge /></div>
        ) : (
          <WinterCompare
            doc={doc}
            onOpenWindow={handleOpenWindowFromCompare}
            onExit={() => setCompareOpen(false)}
          />
        )}

        {empty && !compareOpen ? (
          <div className="winter-empty-overlay">
            <section className="winter-empty-card" aria-labelledby="winter-empty-title">
              <span className="winter-empty-card__eyebrow">Winter workspace</span>
              <h1 id="winter-empty-title">Forecast snow and ice your way</h1>
              <p>
                Winter is a canvas for your own snow and ice calls. Name a time window, add the layers you want, and draw.
                Nothing is preset and nothing is graded: the forecaster makes every call.
              </p>
              <ol className="winter-empty-card__steps">
                <li><strong>Name your windows.</strong> Periods or events. Overlap them, leave gaps, or compare them side by side.</li>
                <li><strong>Build your layers.</strong> Snow or ice, probabilistic or categorical, with your own categories, colors, and ranges.</li>
                <li><strong>Draw your call.</strong> Draw polygons, edit vertices, undo and redo, and write the discussion inline.</li>
              </ol>
              <div className="winter-empty-card__actions">
                <Button type="button" onClick={handleCreateFirstWindow}>Create your first window</Button>
                <Button type="button" variant="outline" onClick={handleLoadExample}>Load example forecast</Button>
              </div>
              <p className="winter-empty-card__meta">Autosaves on this device. Export JSON or a map image with a legend whenever you want.</p>
            </section>
          </div>
        ) : null}
      </div>

      <WinterCloudDialog
        open={cloudDialogOpen}
        onOpenChange={setCloudDialogOpen}
        doc={doc}
        cloudState={cloudState}
        onPlanChange={handlePlanChange}
        onSaveToCloud={handleSaveToCloud}
        onOpenCloudCopy={handleOpenCloudCopy}
        onExportJson={handleExportJsonForCloud}
        onDeleteCloudCopy={handleDeleteCloudCopy}
        notify={notify}
      />
      <WinterExportDialog
        open={exportDialogOpen}
        onOpenChange={setExportDialogOpen}
        doc={doc}
        notify={notify}
      />
    </div>
  );
};

export default WinterWorkspace;
