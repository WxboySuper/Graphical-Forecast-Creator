/** Winter's bottom-tab layout. Forecast state and map behavior come from core. */
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import type OLMap from 'ol/Map';
import { useAppLayout } from '../../Layout';
import UnofficialBadge from '../../Map/UnofficialBadge';
import { WinterToolbar } from '../core/WinterToolbar';
import { WinterLegend } from '../core/WinterLegend';
import { WinterCompare } from '../core/WinterCompare';
import { WinterSaveDialog } from '../core/WinterDialogs';
import { useWinterForecast } from '../core/useWinterForecast';
import { useWinterCloud } from '../core/useWinterCloud';
import { useWinterMapExport } from '../core/useWinterMapExport';
import { useWinterWorkspaceActions, type WinterSetupGap, type WinterStartView } from '../core/useWinterWorkspaceActions';
import ExportModal from '../../DrawingTools/ExportModal';
import { trackEvent } from '../../../lib/telemetry/events';
import { getActiveLayer, isEmptyDoc } from '../core/winterModel';
import type { WinterNotify } from '../core/winterTypes';
import { DiscussionPanel } from '../sidebar/panels/DiscussionPanel';
import { TimelinePanel } from '../sidebar/panels/TimelinePanel';
import { BottomDock, BottomHeader, EmptyOverlay, type BottomTab, type Surface } from './WinterBottomParts';
import '../core/Winter.css';
import './WinterBottomWorkspace.css';

const WinterMap = lazy(() => import('../core/WinterMap').then((module) => ({ default: module.WinterMap })));

// The bottom layout keeps one generic draw-blocked toast and one box toast for every gap or category state.
const bottomSetupMessage = (): string => 'Create a time window and layer first.';
const bottomBoxAddedMessage = (): string => 'Area added at the center of the view';
// Each missing window or layer opens the matching bottom tab.
const bottomRevealTab = (gap: WinterSetupGap): BottomTab => (gap === 'window' ? 'windows' : 'layers');

export interface WinterBottomWorkspaceProps {
  userId?: string | null;
  authReady?: boolean;
  /** Optional controls the host page renders in the header, such as the layout switch. */
  headerExtra?: React.ReactNode;
}

export const WinterBottomWorkspace: React.FC<WinterBottomWorkspaceProps> = ({ userId = null, authReady = true, headerExtra }) => {
  const { addToast } = useAppLayout();
  const notify = useCallback<WinterNotify>((message, type = 'info') => addToast(message, type), [addToast]);
  const controller = useWinterForecast(userId, authReady);
  const { doc, updateDoc, undo, redo, canUndo, canRedo, tool, setTool, selectedAreaId, selectArea, setActiveLayerId } = controller;
  const [surface, setSurface] = useState<Surface>('map');
  const [bottomTab, setBottomTab] = useState<BottomTab>('draw');
  const [compareOpen, setCompareOpen] = useState(false);
  const [windowFormRequestKey, setWindowFormRequestKey] = useState(0);
  const [map, setMap] = useState<OLMap | null>(null);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const { isModalOpen: isExportModalOpen, isExporting, initiateExport, confirmExport, cancelExport } = useWinterMapExport(map, notify);
  const forceLegendOpen = isExportModalOpen || isExporting;
  const cloud = useWinterCloud({ userId, enabled: authReady, replaceStoredForecast: controller.replaceStoredForecast, notify });
  const actions = useWinterWorkspaceActions({
    controller,
    notify,
    map,
    forgetCloudCopy: cloud.forgetCloudCopy,
    setCompareOpen,
    setSaveDialogOpen,
    setupMessage: bottomSetupMessage,
    revealSetup: (gap) => setBottomTab(bottomRevealTab(gap)),
    boxAddedMessage: bottomBoxAddedMessage,
    landAfterReplace: (view: WinterStartView) => {
      setSurface('map');
      setBottomTab(view);
    },
  });

  const empty = useMemo(() => isEmptyDoc(doc), [doc]);
  const canDraw = Boolean(doc.activeWindowId && getActiveLayer(doc));

  useEffect(() => {
    trackEvent('winter_workspace_opened', 'winter');
    trackEvent('winter_layout_used', 'bottom');
  }, []);

  const exitCompare = (): void => {
    setCompareOpen(false);
    setTool('select');
  };
  const openWindowFromCompare = (id: string): void => {
    actions.handleSelectWindow(id);
    setTool('select');
  };
  const toggleCompare = (): void => {
    if (!compareOpen) setTool('select');
    setCompareOpen(!compareOpen);
  };
  const startForecast = (): void => {
    setBottomTab('windows');
    setWindowFormRequestKey((key) => key + 1);
  };
  const openWindowFromTimeline = (id: string): void => {
    actions.handleSelectWindow(id);
    setSurface('map');
    setBottomTab('windows');
  };
  const openExport = (): void => {
    setCompareOpen(false);
    // The capture reads the live map, so it must be on screen.
    setSurface('map');
    initiateExport();
  };

  return (
    <div className="winter-workspace winter-bottom" data-testid="winter-bottom-workspace">
      <BottomHeader surface={surface} onSurface={setSurface} saveStatus={controller.saveStatus} lastSaved={controller.lastSaved}
        extra={headerExtra} onOpenSave={() => setSaveDialogOpen(true)} onOpenExport={openExport} />

      <main className="winter-bottom__main">
        <section id="winter-surface-panel-map" role="tabpanel" aria-labelledby="winter-surface-tab-map" className="winter-bottom__map" aria-label="Winter forecast map" hidden={surface !== 'map'}>
              <div hidden={compareOpen}>
                  <div className="winter-map-export-root" data-testid="winter-map-export-root">
                    <Suspense fallback={<div className="winter-map winter-map--loading" role="status">Loading map…</div>}>
                      <WinterMap doc={doc} activeWindowId={doc.activeWindowId} selectedAreaId={selectedAreaId} tool={tool}
                        onSelectArea={selectArea} onAreaDrawn={actions.handleAreaDrawn} onAreaModified={actions.handleAreaModified}
                        onDrawRejected={(reason) => notify(reason, 'warning')} onMapReady={setMap} />
                    </Suspense>
                    <WinterLegend doc={doc} forceOpen={forceLegendOpen} />
                    <div className="winter-unofficial"><UnofficialBadge /></div>
                  </div>
                  <WinterToolbar tool={tool} canDraw={canDraw} canUndo={canUndo} canRedo={canRedo} canDelete={Boolean(selectedAreaId)}
                    onSelectTool={() => setTool('select')} onDrawTool={actions.handleDrawTool} onAddBox={actions.handleAddBox}
                    onUndo={undo} onRedo={redo} onDelete={actions.handleDeleteSelectedArea} />
              </div>
              {compareOpen ? <WinterCompare doc={doc} onOpenWindow={openWindowFromCompare} onExit={exitCompare} /> : null}
              {/* The export root carries its own notice; compare hides that root, so it needs one here. */}
              {compareOpen ? <div className="winter-unofficial"><UnofficialBadge /></div> : null}
              {empty && !compareOpen ? <EmptyOverlay onStart={startForecast} onSample={actions.handleLoadSample} /> : null}
        </section>
          <BottomDock hidden={surface !== 'map'} doc={doc} tab={bottomTab} onTab={setBottomTab} tool={tool} updateDoc={updateDoc} notify={notify}
              compareOpen={compareOpen} windowFormRequestKey={windowFormRequestKey} selectedAreaId={selectedAreaId}
              onToggleCompare={toggleCompare} onSelectWindow={actions.handleSelectWindow}
              onAddWindow={actions.handleAddWindow} onSelectLayer={setActiveLayerId} onSelectArea={selectArea} onSetTool={setTool}
              onDeleteSelected={actions.handleDeleteSelectedArea} onUpdateAreaCategory={actions.handleUpdateAreaCategory}
              onUpdateAreaThreshold={actions.handleUpdateAreaThreshold} />
        <section id="winter-surface-panel-discussion" role="tabpanel" aria-labelledby="winter-surface-tab-discussion" className="winter-bottom__surface-panel" aria-label="Winter discussion" hidden={surface !== 'discussion'}>
          <DiscussionPanel discussion={doc.discussion} resetKey={controller.discussionResetKey} onChange={actions.handleDiscussionChange} />
        </section>
        <section id="winter-surface-panel-timeline" role="tabpanel" aria-labelledby="winter-surface-tab-timeline" className="winter-bottom__surface-panel" aria-label="Winter timeline" hidden={surface !== 'timeline'}>
          <TimelinePanel doc={doc} onAddTimelineEntry={actions.handleAddTimelineEntry} onSelectWindow={openWindowFromTimeline} />
        </section>
      </main>

      <WinterSaveDialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen} doc={doc} updateDoc={updateDoc} saveStatus={controller.saveStatus}
        lastSaved={controller.lastSaved} cloudState={cloud.cloudState} onSaveToCloud={cloud.saveToCloud}
        onExportJson={actions.handleExportJson} onImportJsonText={actions.handleImportJsonText} onNewBlank={actions.handleNewBlank} onLoadSample={actions.handleLoadSample} notify={notify} />
      <ExportModal isOpen={isExportModalOpen} onConfirm={confirmExport} onCancel={cancelExport} />
    </div>
  );
};

export default WinterBottomWorkspace;
