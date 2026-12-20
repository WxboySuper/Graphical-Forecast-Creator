/** Winter's bottom-tab layout. Forecast state and map behavior come from core. */
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import type OLMap from 'ol/Map';
import { useAppLayout } from '../../Layout';
import UnofficialBadge from '../../Map/UnofficialBadge';
import { WinterToolbar } from '../core/WinterToolbar';
import { WinterLegend } from '../core/WinterLegend';
import { WinterCompare } from '../core/WinterCompare';
import { WinterExportDialog, WinterSaveDialog } from '../core/WinterDialogs';
import { useWinterForecast } from '../core/useWinterForecast';
import { trackEvent } from '../../../lib/telemetry/events';
import { getActiveLayer, isEmptyDoc } from '../core/winterModel';
import type { WinterNotify } from '../core/winterTypes';
import { DiscussionPanel } from '../sidebar/panels/DiscussionPanel';
import { TimelinePanel } from '../sidebar/panels/TimelinePanel';
import { BottomDock, BottomHeader, EmptyOverlay } from './WinterBottomParts';
import { useWinterBottomActions, type BottomTab, type Surface } from './useWinterBottomActions';
import '../core/Winter.css';
import './WinterBottomWorkspace.css';

const WinterMap = lazy(() => import('../core/WinterMap').then((module) => ({ default: module.WinterMap })));

export interface WinterBottomWorkspaceProps {
  userId?: string | null;
  authReady?: boolean;
}

export const WinterBottomWorkspace: React.FC<WinterBottomWorkspaceProps> = ({ userId = null, authReady = true }) => {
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
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const actions = useWinterBottomActions({ controller, notify, map, setCompareOpen, setSurface, setBottomTab, setSaveDialogOpen });

  const empty = useMemo(() => isEmptyDoc(doc), [doc]);
  const canDraw = Boolean(doc.activeWindowId && getActiveLayer(doc));

  useEffect(() => {
    trackEvent('winter_workspace_opened', 'winter');
    trackEvent('winter_layout_used', 'bottom');
  }, []);

  const startForecast = (): void => {
    setBottomTab('windows');
    setWindowFormRequestKey((key) => key + 1);
  };
  const openWindowFromTimeline = (id: string): void => {
    actions.handleSelectWindow(id);
    setSurface('map');
    setBottomTab('windows');
  };

  return (
    <div className="winter-workspace winter-bottom" data-testid="winter-bottom-workspace">
      <BottomHeader surface={surface} onSurface={setSurface} saveStatus={controller.saveStatus} lastSaved={controller.lastSaved}
        onOpenSave={() => setSaveDialogOpen(true)} onOpenExport={() => setExportDialogOpen(true)} />

      <main className="winter-bottom__main">
        {surface === 'map' ? (
          <>
            <section className="winter-bottom__map" aria-label="Winter forecast map">
              {!compareOpen ? (
                <>
                  <Suspense fallback={<div className="winter-map winter-map--loading" role="status">Loading map…</div>}>
                    <WinterMap doc={doc} activeWindowId={doc.activeWindowId} selectedAreaId={selectedAreaId} tool={tool}
                      onSelectArea={selectArea} onAreaDrawn={actions.handleAreaDrawn} onAreaModified={actions.handleAreaModified} onMapReady={setMap} />
                  </Suspense>
                  <WinterToolbar tool={tool} canDraw={canDraw} canUndo={canUndo} canRedo={canRedo} canDelete={Boolean(selectedAreaId)}
                    onSelectTool={() => setTool('select')} onDrawTool={actions.handleDrawTool} onAddBox={actions.handleAddBox}
                    onUndo={undo} onRedo={redo} onDelete={actions.handleDeleteSelectedArea} />
                  <WinterLegend doc={doc} />
                </>
              ) : (
                <WinterCompare doc={doc} onOpenWindow={actions.handleSelectWindow} onExit={() => setCompareOpen(false)} />
              )}
              <div className="winter-unofficial"><UnofficialBadge /></div>
              {empty && !compareOpen ? <EmptyOverlay onStart={startForecast} onSample={actions.handleLoadSample} /> : null}
            </section>
            <BottomDock doc={doc} tab={bottomTab} onTab={setBottomTab} tool={tool} updateDoc={updateDoc} notify={notify}
              compareOpen={compareOpen} windowFormRequestKey={windowFormRequestKey} selectedAreaId={selectedAreaId}
              onToggleCompare={() => setCompareOpen((open) => !open)} onSelectWindow={actions.handleSelectWindow}
              onAddWindow={actions.handleAddWindow} onSelectLayer={setActiveLayerId} onSelectArea={selectArea} onSetTool={setTool}
              onDeleteSelected={actions.handleDeleteSelectedArea} onUpdateAreaCategory={actions.handleUpdateAreaCategory} />
          </>
        ) : (
          <section className="winter-bottom__surface-panel" aria-label={surface === 'discussion' ? 'Winter discussion' : 'Winter timeline'}>
            {surface === 'discussion' ? <DiscussionPanel discussion={doc.discussion} resetKey={controller.discussionResetKey} onChange={actions.handleDiscussionChange} /> : null}
            {surface === 'timeline' ? <TimelinePanel doc={doc} onAddTimelineEntry={actions.handleAddTimelineEntry} onSelectWindow={openWindowFromTimeline} /> : null}
          </section>
        )}
      </main>

      <WinterSaveDialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen} doc={doc} updateDoc={updateDoc} saveStatus={controller.saveStatus}
        lastSaved={controller.lastSaved} cloudState={actions.cloudState} onPlanChange={(plan) => actions.setCloudState((previous) => ({ ...previous, plan }))}
        onSaveToCloud={actions.handleSaveToCloud} onOpenCloudCopy={actions.handleOpenCloudCopy} onDeleteCloudCopy={actions.handleDeleteCloudCopy}
        onExportJson={actions.handleExportJson} onImportJsonText={actions.handleImportJsonText} onNewBlank={actions.handleNewBlank} onLoadSample={actions.handleLoadSample} notify={notify} />
      <WinterExportDialog open={exportDialogOpen} onOpenChange={setExportDialogOpen} doc={doc} notify={notify} onExported={(format) => trackEvent('winter_exported', format)} />
    </div>
  );
};

export default WinterBottomWorkspace;
