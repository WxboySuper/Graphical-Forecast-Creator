/**
 * Winter sidebar layout: a full-bleed OpenLayers map beside a narrow,
 * collapsible rail with Forecast, Timeline, and Discuss tabs. All model state,
 * persistence, undo/redo, export, and map drawing live in `../core` so another
 * Winter layout can render the same workspace without this chrome.
 */
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import type OLMap from 'ol/Map';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useAppLayout } from '../../Layout';
import { Button } from '../../ui/button';
import UnofficialBadge from '../../Map/UnofficialBadge';
import { WinterToolbar } from '../core/WinterToolbar';
import { WinterLegend } from '../core/WinterLegend';
import { WinterCompare } from '../core/WinterCompare';
import { WinterRail, type WinterRailTab } from './WinterRail';
import { WinterSaveDialog } from '../core/WinterDialogs';
import { useWinterForecast } from '../core/useWinterForecast';
import { useWinterCloud } from '../core/useWinterCloud';
import { useWinterMapExport } from '../core/useWinterMapExport';
import { useWinterWorkspaceActions, type WinterSetupGap } from '../core/useWinterWorkspaceActions';
import { trackEvent } from '../../../lib/telemetry/events';
import ExportModal from '../../DrawingTools/ExportModal';
import { getActiveLayer, isEmptyDoc } from '../core/winterModel';
import type { WinterNotify } from '../core/winterTypes';
import '../core/Winter.css';

// Load the OpenLayers map separately so the Winter route itself stays inside the lazy-route budget.
const WinterMap = lazy(() => import('../core/WinterMap').then((module) => ({ default: module.WinterMap })));

// The sidebar layout names the window or layer it is missing and opens the Forecast rail for either.
const sidebarSetupMessage = (gap: WinterSetupGap): string => (gap === 'window' ? 'Create a time window first.' : 'Add a layer first.');
const sidebarBoxAddedMessage = (hasCategory: boolean): string => (hasCategory
  ? 'Area added at the center of the view'
  : 'Area added at the center of the view. Add a category to color it.');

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
  const {
    doc,
    updateDoc,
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

  // Every rail reveal opens the Forecast tab, whichever window or layer is missing.
  const revealForecastRail = useCallback(() => {
    setRailTab('forecast');
    setRailOpen(true);
  }, []);

  const actions = useWinterWorkspaceActions({
    controller,
    notify,
    map,
    forgetCloudCopy: cloud.forgetCloudCopy,
    setCompareOpen,
    setSaveDialogOpen,
    setupMessage: sidebarSetupMessage,
    revealSetup: revealForecastRail,
    boxAddedMessage: sidebarBoxAddedMessage,
    landAfterReplace: revealForecastRail,
  });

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

  const handleSelectTool = useCallback(() => setTool('select'), [setTool]);

  const handleSelectLayer = useCallback((id: string) => {
    setActiveLayerId(id);
  }, [setActiveLayerId]);

  const handleStartForecast = useCallback(() => {
    setRailOpen(true);
    setRailTab('forecast');
    setWindowFormRequestKey((key) => key + 1);
  }, []);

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
          onSelectWindow={actions.handleSelectWindow}
          onAddWindow={actions.handleAddWindow}
          onAddTimelineEntry={actions.handleAddTimelineEntry}
          onSelectLayer={handleSelectLayer}
          onDeleteSelectedArea={actions.handleDeleteSelectedArea}
          onUpdateAreaCategory={actions.handleUpdateAreaCategory}
          onUpdateAreaThreshold={actions.handleUpdateAreaThreshold}
          onDiscussionChange={actions.handleDiscussionChange}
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
              onAreaDrawn={actions.handleAreaDrawn}
              onAreaModified={actions.handleAreaModified}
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
            onDrawTool={actions.handleDrawTool}
            onAddBox={actions.handleAddBox}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onDelete={actions.handleDeleteSelectedArea}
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
                <Button type="button" variant="outline" onClick={actions.handleLoadSample}>Load the sample storm</Button>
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
        onExportJson={actions.handleExportJson}
        onImportJsonText={actions.handleImportJsonText}
        onNewBlank={actions.handleNewBlank}
        onLoadSample={actions.handleLoadSample}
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
