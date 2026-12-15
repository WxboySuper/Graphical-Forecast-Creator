// @codescene(disable:"Overall Code Complexity")
/**
 * Winter forecast workspace: the Severe shell pattern (surface switcher over
 * a full height map) with a tabbed toolbar underneath. Time windows, layers,
 * and categories live in the toolbar; discussion opens full width or beside
 * the map; the storm timeline is its own surface. State is local to this
 * prototype and autosaves on this device. Cloud saving is not built here.
 */
import React, { useEffect, useState } from 'react';
import { FileText, List, Map as MapIcon, PanelRight, RectangleHorizontal, Snowflake, type LucideIcon } from 'lucide-react';
import type { Polygon } from 'geojson';
import { trackEvent } from '../../lib/telemetry/events';
import { handleTablistKeyDown } from '../../utils/tablistKeyboard';
import {
  PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, useDiscussionLayoutChoice, useResizableDiscussionPanel,
  type DiscussionLayout,
} from '../ForecastWorkspace/useSevereDiscussionLayout';
import '../ForecastWorkspace/SevereWorkspaceShell.css';
import '../Mesoscale/Mesoscale.css';
import '../Map/StatusOverlay.css';
import { Button } from '../ui/button';
import { MesoscaleMap } from '../Mesoscale/MesoscaleMap';
import { WinterDiscussionEditor } from './WinterDiscussionEditor';
import { WinterMapPane } from './WinterMapPane';
import { WinterTimelinePanel } from './WinterTimelinePanel';
import { WinterToolbar, type WinterToolbarProps } from './WinterToolbar';
import './WinterWorkspace.css';
import {
  findCategory, findLayer, findWindow, resolveWindowPolygons,
  type WinterWindow,
} from './winterModel';
import { useWinterWorkspaceState } from './useWinterWorkspaceState';

type WinterSurface = 'map' | 'discussion' | 'timeline';

const SURFACES: ReadonlyArray<{ id: WinterSurface; label: string; icon: LucideIcon }> = [
  { id: 'map', label: 'Map', icon: MapIcon },
  { id: 'discussion', label: 'Discussion', icon: FileText },
  { id: 'timeline', label: 'Timeline', icon: List },
];

const LAYOUTS: ReadonlyArray<{ id: DiscussionLayout; label: string; icon: LucideIcon }> = [
  { id: 'tabs', label: 'Full width', icon: RectangleHorizontal },
  { id: 'panel', label: 'Side panel', icon: PanelRight },
];

/** Autosave pill shown in the surface bar, following the workflow saved state pattern. */
const AutosavePill: React.FC<{ label: string }> = ({ label }) => (
  <span className="winter-autosave" role="status">
    <Snowflake className="winter-autosave__icon" aria-hidden="true" />
    {label}
  </span>
);

/** Surface switcher bar with autosave status and discussion layout choice. */
function SurfaceBar({ surface, onSurfaceChange, autosaveLabel, layout }: {
  surface: WinterSurface;
  onSurfaceChange: (next: WinterSurface) => void;
  autosaveLabel: string;
  layout: ReturnType<typeof useDiscussionLayoutChoice>;
}) {
  return (
    <div className="severe-workspace__bar">
      <div className="severe-workspace__tabs" role="tablist" aria-label="Winter forecast workspace" onKeyDown={handleTablistKeyDown}>
        {SURFACES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            className="severe-workspace__tab"
            title={label}
            tabIndex={surface === id ? 0 : -1}
            aria-selected={surface === id}
            onClick={() => onSurfaceChange(id)}
          >
            <Icon className="severe-workspace__tabIcon" aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
        <AutosavePill label={autosaveLabel} />
      </div>
      {layout.isCompact ? null : (
        <div className="severe-workspace__layout" role="group" aria-label="Discussion layout">
          <span className="severe-workspace__layoutLabel" aria-hidden="true">Discussion opens</span>
          <div className="severe-workspace__segments">
            {LAYOUTS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className="severe-workspace__segment"
                aria-pressed={layout.preferred === id}
                disabled={layout.isForced}
                title={layout.isForced ? 'Set by the page link' : undefined}
                onClick={() => layout.setLayout(id)}
              >
                <Icon className="severe-workspace__tabIcon" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Numbered first steps shown on the empty map. */
function EmptyMapSteps() {
  return (
    <ol className="winter-map-empty__steps">
      <li><strong>Name a window.</strong> A period like overnight, or an event like a lake band. Windows can overlap.</li>
      <li><strong>Add a layer.</strong> Snow or ice, categorical or probabilistic, with your own thresholds.</li>
      <li><strong>Draw on the map,</strong> then write the discussion in the Discussion tab.</li>
    </ol>
  );
}

/** First visit empty state over a blank basemap pane. */
function EmptyMapState({ onCreateFirst, onLoadExample }: { onCreateFirst: () => void; onLoadExample: () => void }) {
  return (
    <>
      <div className="winter-map-pane" aria-hidden="true">
        <MesoscaleMap layers={[]} domainBounds={[-125, 24, -66, 50]} />
      </div>
      <div className="winter-map-empty" role="status">
        <h2>Start your first winter forecast</h2>
        <p>No windows, layers, or polygons yet. Nothing here is preset for you, and nothing locks until you draw.</p>
        <EmptyMapSteps />
        <div className="winter-map-empty__actions">
          <Button type="button" size="sm" onClick={onCreateFirst}>Create first window</Button>
          <Button type="button" size="sm" variant="outline" onClick={onLoadExample}>Load example storm</Button>
        </div>
      </div>
    </>
  );
}

type WinterMapColumnProps = WinterToolbarProps & {
  displayWindows: WinterWindow[];
  canUndo: boolean;
  canRedo: boolean;
  onDrawn: (polygon: Polygon) => void;
  onModified: (id: string, polygon: Polygon) => void;
  onDeletePolygon: (id: string) => void;
  onDeleteSelected: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onCreateFirst: () => void;
};

/** Map panes for the active or compared windows, plus the bottom toolbar. */
function WinterMapColumn(props: WinterMapColumnProps) {
  const { state, displayWindows } = props;
  const activeWindow = findWindow(state, state.activeWindowId) ?? displayWindows[0];
  return (
    <>
      <div className="winter-maps">
        {displayWindows.length === 0 ? (
          <EmptyMapState onCreateFirst={props.onCreateFirst} onLoadExample={props.onLoadExample} />
        ) : displayWindows.map((win) => (
          <WinterMapPane
            key={win.id}
            state={state}
            window={win}
            resolved={resolveWindowPolygons(state, win.id)}
            interactive={win.id === (activeWindow?.id ?? displayWindows[0].id)}
            showLabel={displayWindows.length > 1}
            tool={props.tool}
            selectedPolygonId={win.id === activeWindow?.id ? props.selectedPolygonId : null}
            canUndo={props.canUndo}
            canRedo={props.canRedo}
            onToolChange={props.onToolChange}
            onDrawn={props.onDrawn}
            onModified={props.onModified}
            onSelectPolygon={props.onSelectPolygon}
            onDeletePolygon={props.onDeletePolygon}
            onDeleteSelected={props.onDeleteSelected}
            onUndo={props.onUndo}
            onRedo={props.onRedo}
          />
        ))}
      </div>
      <WinterToolbar {...props} />
    </>
  );
}

// @codescene(disable:"Complex Method", disable:"Complex Conditional", disable:"Large Method", disable:"Bumpy Road Ahead")
/** Renders the Winter workspace shell and owns its local prototype state. */
export const WinterWorkspace: React.FC = () => {
  const [surface, setSurface] = useState<WinterSurface>('map');
  const layout = useDiscussionLayoutChoice();
  const panel = useResizableDiscussionPanel();
  const ws = useWinterWorkspaceState();
  const {
    state, mutate, tool, setTool, selectedPolygon,
    autosaveLabel, cloudMeta, notice, displayWindows,
    canUndoPolygons, canRedoPolygons, undo, redo,
    handleSelectWindow, handleToggleCompare, handleAddWindow,
    handleSelectLayer, handleSelectDrawCategory, handleToggleLayerVisible,
    handleMoveLayer, handleAddLayer, handleRenameLayer, handleLayerKindChange,
    handleUpdateCategory, handleAddCategory, handleDeleteCategory,
    handleUnitsChange, handleSelectPolygon, handleDrawn, handleModified,
    handleDeletePolygon, handleDeleteSelected, handleAddTimelineEntry,
    handleExportJson, handleExportImage, handleImportFile,
    handleClearLocal, handleLoadExample, handleCreateFirst,
  } = ws;

  useEffect(() => {
    trackEvent('winter_workspace_opened', 'winter');
  }, []);

  const panelOpen = layout.effective === 'panel' && surface === 'discussion';
  const fullDiscussion = surface === 'discussion' && !panelOpen;
  const mapHidden = surface === 'timeline' || fullDiscussion;

  const discussionContent = (
    <WinterDiscussionEditor
      value={state.discussion}
      onChange={(value) => mutate((current) => ({ ...current, discussion: value }))}
    />
  );

  return (
    <div className={`severe-workspace winter-workspace severe-workspace--${layout.effective}`} data-surface={surface} data-testid="winter-workspace">
      <SurfaceBar surface={surface} onSurfaceChange={setSurface} autosaveLabel={autosaveLabel} layout={layout} />

      <div className="severe-workspace__content">
        <div
          className={`severe-workspace__map winter-map-column${mapHidden ? ' is-offscreen' : ''}`}
          aria-hidden={mapHidden}
          inert={mapHidden ? true : undefined}
          data-testid="winter-workspace-map"
        >
          <WinterMapColumn
            state={state}
            tool={tool}
            selectedPolygonId={selectedPolygon?.id ?? null}
            onSelectPolygon={handleSelectPolygon}
            selectedPolygonLabel={selectedPolygon
              ? `${selectedPolygon.label} · ${(findLayer(state, selectedPolygon.layerId)?.name ?? 'layer')} · ${(findCategory(findLayer(state, selectedPolygon.layerId), selectedPolygon.categoryId)?.label ?? 'category')}`
              : null}
            autosaveLabel={autosaveLabel}
            cloudMeta={cloudMeta}
            onToolChange={setTool}
            onSelectWindow={handleSelectWindow}
            onToggleCompare={handleToggleCompare}
            onAddWindow={handleAddWindow}
            onSelectLayer={handleSelectLayer}
            onSelectDrawCategory={handleSelectDrawCategory}
            onToggleLayerVisible={handleToggleLayerVisible}
            onMoveLayer={handleMoveLayer}
            onAddLayer={handleAddLayer}
            onRenameLayer={handleRenameLayer}
            onLayerKindChange={handleLayerKindChange}
            onUpdateCategory={handleUpdateCategory}
            onAddCategory={handleAddCategory}
            onDeleteCategory={handleDeleteCategory}
            onUnitsChange={handleUnitsChange}
            onImportFile={handleImportFile}
            onExportJson={handleExportJson}
            onExportImage={handleExportImage}
            onCloudSave={ws.handleCloudSave}
            onCloudOpen={ws.handleCloudOpen}
            onCloudExport={handleExportJson}
            onCloudDelete={ws.handleCloudDelete}
            onClearLocal={handleClearLocal}
            onLoadExample={handleLoadExample}
            displayWindows={displayWindows}
            canUndo={canUndoPolygons}
            canRedo={canRedoPolygons}
            onDrawn={handleDrawn}
            onModified={handleModified}
            onDeletePolygon={handleDeletePolygon}
            onDeleteSelected={handleDeleteSelected}
            onUndo={undo}
            onRedo={redo}
            onCreateFirst={handleCreateFirst}
          />
        </div>

        {panelOpen ? (
          <>
            <div
              className="severe-workspace__splitter"
              role="separator"
              aria-label="Resize discussion panel"
              aria-orientation="vertical"
              aria-valuemin={PANEL_MIN_WIDTH}
              aria-valuemax={PANEL_MAX_WIDTH}
              aria-valuenow={panel.width}
              tabIndex={0}
              onPointerDown={panel.startResize}
              onPointerUp={panel.stopResize}
              onPointerCancel={panel.stopResize}
              onLostPointerCapture={panel.stopResize}
              onKeyDown={panel.handleKeyDown}
            />
            <aside
              className="severe-workspace__discussion"
              style={{ width: panel.width, flexBasis: panel.width }}
              aria-label="Winter discussion"
            >
              {discussionContent}
            </aside>
          </>
        ) : null}

        {fullDiscussion ? (
          <section className="severe-workspace__discussion severe-workspace__discussion--full" role="tabpanel" aria-label="Winter discussion">
            {discussionContent}
          </section>
        ) : null}

        {surface === 'timeline' ? (
          <section className="severe-workspace__review winter-timeline-surface" role="tabpanel" aria-label="Storm timeline">
            <WinterTimelinePanel
              entries={state.timeline}
              windows={state.windows}
              onAdd={handleAddTimelineEntry}
              onSelectWindow={(id) => { handleSelectWindow(id); setSurface('map'); }}
            />
          </section>
        ) : null}
      </div>

      {notice ? (
        <div className="winter-toast" role="status">{notice}</div>
      ) : null}
    </div>
  );
};
