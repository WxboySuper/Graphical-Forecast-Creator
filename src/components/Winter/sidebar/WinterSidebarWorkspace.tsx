/**
 * Winter sidebar layout: a full-bleed OpenLayers map beside a narrow,
 * collapsible rail with Forecast, Timeline, and Discuss tabs. All model state,
 * persistence, undo/redo, export, and map drawing live in `../core` so another
 * Winter layout can render the same workspace without this chrome.
 */
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import type OLMap from 'ol/Map';
import type { Polygon } from 'geojson';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useAppLayout } from '../../Layout';
import { Button } from '../../ui/button';
import UnofficialBadge from '../../Map/UnofficialBadge';
import { centerBoxPolygon } from '../core/mapBox';
import { WinterToolbar } from '../core/WinterToolbar';
import { WinterLegend } from '../core/WinterLegend';
import { WinterCompare } from '../core/WinterCompare';
import { WinterRail, type WinterRailTab } from './WinterRail';
import { WinterSaveDialog } from '../core/WinterDialogs';
import { useWinterForecast } from '../core/useWinterForecast';
import { useWinterCloud } from '../core/useWinterCloud';
import { useWinterMapExport } from '../core/useWinterMapExport';
import type { NewTimelineInput } from './panels/TimelinePanel';
import type { NewWindowInput } from './panels/WindowsPanel';
import { trackEvent } from '../../../lib/telemetry/events';
import { downloadJsonExport } from '../core/winterExport';
import ExportModal from '../../DrawingTools/ExportModal';
import {
  createBlankDoc,
  createExampleDoc,
  getActiveLayer,
  isEmptyDoc,
  newId,
  sanitizeWinterDoc,
} from '../core/winterModel';
import { toastName } from '../core/winterToastText';
import type {
  WinterArea,
  WinterNotify,
  WinterTimelineEntry,
  WinterWindow,
} from '../core/winterTypes';
import '../core/Winter.css';

// Load the OpenLayers map separately so the Winter route itself stays inside the lazy-route budget.
const WinterMap = lazy(() => import('../core/WinterMap').then((module) => ({ default: module.WinterMap })));

// skipcq: JS-D1001

export interface WinterSidebarWorkspaceProps {
  /** Signed-in account id, or null for the anonymous local workspace. */
  userId?: string | null;
  /** False while auth is still resolving so the draft restore waits for the account scope. */
  authReady?: boolean;
}

// skipcq: JS-D1001
// @codescene(disable:"Complex Method", disable:"Large Method")
// skipcq: JS-D1001
export const WinterSidebarWorkspace: React.FC<WinterSidebarWorkspaceProps> = ({ userId = null, authReady = true }) => {
  const { addToast } = useAppLayout();
  const notify = useCallback<WinterNotify>((message, type = 'info') => {
    addToast(message, type);
  }, [addToast]);

  const controller = useWinterForecast(userId, authReady);
  const cloud = useWinterCloud({ userId, enabled: authReady, replaceStoredForecast: controller.replaceStoredForecast, notify });
  const { forgetCloudCopy } = cloud;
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
  const [railTab, setRailTab] = useState<WinterRailTab>('forecast');
  const [compareOpen, setCompareOpen] = useState(false);
  const [windowFormRequestKey, setWindowFormRequestKey] = useState(0);
  const [map, setMap] = useState<OLMap | null>(null);
  const { isModalOpen: isExportModalOpen, isExporting, initiateExport, confirmExport, cancelExport } = useWinterMapExport(map, notify);
  const forceLegendOpen = isExportModalOpen || isExporting;

  const [saveDialogOpen, setSaveDialogOpen] = useState(false);

  const empty = useMemo(() => isEmptyDoc(doc), [doc]);
  const activeWindow = doc.windows.find((window) => window.id === doc.activeWindowId) ?? null;
  const activeLayer = getActiveLayer(doc);
  const canDraw = Boolean(activeWindow && activeLayer);

  useEffect(() => {
    trackEvent('winter_workspace_opened', 'winter');
    trackEvent('winter_layout_used', 'sidebar');
  }, []);

  // Picking an area on the map keeps its editor visible in the Forecast tab, like the Mesoscale workspace.
  useEffect(() => {
    if (!selectedAreaId) return;
    setRailTab('forecast');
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
    trackEvent('winter_area_drawn', 'draw');
    const category = layer.categories.find((item) => item.id === categoryId);
    notify(category ? `Area added to ${toastName(layer.name)} as ${toastName(category.label)}` : `Area added to ${toastName(layer.name)}`, 'success');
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
      setRailTab('forecast');
      setRailOpen(true);
      return;
    }
    const layer = getActiveLayer(doc);
    if (!layer) {
      notify('Add a layer first.', 'warning');
      setRailTab('forecast');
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
    trackEvent('winter_area_drawn', 'box');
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
    trackEvent('winter_window_created', window.type);
    notify(`Created window "${toastName(window.name)}"`, 'success');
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

  const handleUpdateAreaThreshold = useCallback((areaId: string, threshold: number | null) => {
    commitAreas(
      (areas) => areas.map((area) => (area.id === areaId ? { ...area, threshold } : area)),
      `${areaId}:threshold`,
    );
  }, [commitAreas]);

  const handleDiscussionChange = useCallback((html: string) => {
    updateDoc((previous) => (previous.discussion === html ? previous : { ...previous, discussion: html }));
  }, [updateDoc]);

  const handleNewBlank = useCallback(() => {
    replaceDoc({ ...createBlankDoc(), amountUnit: doc.amountUnit });
    forgetCloudCopy();
    setCompareOpen(false);
    setRailTab('forecast');
    setRailOpen(true);
    setSaveDialogOpen(false);
    notify('Blank forecast started. Create a window, then add a layer.', 'info');
  }, [forgetCloudCopy, doc.amountUnit, notify, replaceDoc]);

  const handleLoadSample = useCallback(() => {
    replaceDoc(createExampleDoc());
    forgetCloudCopy();
    setCompareOpen(false);
    setRailTab('forecast');
    setRailOpen(true);
    setSaveDialogOpen(false);
    trackEvent('winter_sample_loaded', 'winter');
    notify('Loaded the sample storm', 'success');
  }, [forgetCloudCopy, notify, replaceDoc]);

  const handleStartForecast = useCallback(() => {
    setRailOpen(true);
    setRailTab('forecast');
    setWindowFormRequestKey((key) => key + 1);
  }, []);

  const handleExportJson = useCallback(() => {
    downloadJsonExport(doc);
    trackEvent('winter_exported', 'json');
    notify('Exported winter-forecast.json (unofficial forecast notice included)', 'success');
  }, [doc, notify]);

  const handleImportJsonText = useCallback((text: string) => {
    try {
      const sanitized = sanitizeWinterDoc(JSON.parse(text) as unknown);
      if (!sanitized) {
        notify('Could not import that file. Choose a Winter forecast JSON export.', 'error');
        return;
      }
      replaceDoc(sanitized);
      forgetCloudCopy();
      setCompareOpen(false);
      notify('Imported forecast JSON', 'success');
    } catch {
      notify('Could not import that file. Choose a Winter forecast JSON export.', 'error');
    }
  }, [forgetCloudCopy, notify, replaceDoc]);

  const handleOpenExport = useCallback(() => {
    setCompareOpen(false);
    initiateExport();
  }, [initiateExport]);

  const handleOpenWindowFromCompare = useCallback((windowId: string) => {
    setCompareOpen(false);
    setTool('select');
    setActiveWindowId(windowId);
    selectArea(null);
  }, [selectArea, setActiveWindowId, setTool]);

  const handleToggleCompare = useCallback(() => {
    setCompareOpen((open) => {
      if (!open) setTool('select');
      return !open;
    });
  }, [setTool]);

  const handleExitCompare = useCallback(() => {
    setCompareOpen(false);
    setTool('select');
  }, [setTool]);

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
          notify={notify}
          onToggleCompare={handleToggleCompare}
          onSelectWindow={handleSelectWindow}
          onAddWindow={handleAddWindow}
          onAddTimelineEntry={handleAddTimelineEntry}
          onSelectLayer={handleSelectLayer}
          onDeleteSelectedArea={handleDeleteSelectedArea}
          onUpdateAreaCategory={handleUpdateAreaCategory}
          onUpdateAreaThreshold={handleUpdateAreaThreshold}
          onDiscussionChange={handleDiscussionChange}
          onOpenSave={() => setSaveDialogOpen(true)}
          onOpenExport={handleOpenExport}
        />
      </aside>

      <div className="winter-stage">
        <div className="winter-map-export-root" data-testid="winter-map-export-root">
          <Suspense fallback={<div className="winter-map winter-map--loading" role="status">Loading map…</div>}>
            <WinterMap
              doc={doc}
              activeWindowId={doc.activeWindowId}
              selectedAreaId={selectedAreaId}
              tool={tool}
              onSelectArea={handleSelectArea}
              onAreaDrawn={handleAreaDrawn}
              onAreaModified={handleAreaModified}
              onDrawRejected={(reason) => notify(reason, 'warning')}
              onMapReady={setMap}
            />
          </Suspense>

          {!compareOpen ? (
            <>
              <WinterLegend doc={doc} forceOpen={forceLegendOpen} />
              <div className="winter-unofficial"><UnofficialBadge /></div>
            </>
          ) : null}
        </div>

        {!compareOpen ? (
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

        {compareOpen ? (
          <WinterCompare
            doc={doc}
            onOpenWindow={handleOpenWindowFromCompare}
            onExit={handleExitCompare}
          />
        ) : null}

        {/* skipcq: JS-0415 */}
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
                <Button type="button" onClick={handleStartForecast}>Start a forecast</Button>
                <Button type="button" variant="outline" onClick={handleLoadSample}>Load the sample storm</Button>
              </div>
              <p className="winter-empty-card__meta">Autosaves on this device. Export JSON or a map image with a legend whenever you want.</p>
            </section>
          </div>
        ) : null}
      </div>

      <WinterSaveDialog
        open={saveDialogOpen}
        onOpenChange={setSaveDialogOpen}
        doc={doc}
        updateDoc={updateDoc}
        saveStatus={controller.saveStatus}
        lastSaved={controller.lastSaved}
        cloudState={cloud.cloudState}
        onSaveToCloud={cloud.saveToCloud}
        onExportJson={handleExportJson}
        onImportJsonText={handleImportJsonText}
        onNewBlank={handleNewBlank}
        onLoadSample={handleLoadSample}
        notify={notify}
      />
      <ExportModal
        isOpen={isExportModalOpen}
        onConfirm={confirmExport}
        onCancel={cancelExport}
      />
    </div>
  );
};

export default WinterSidebarWorkspace;
