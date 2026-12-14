// @codescene(disable:"Overall Code Complexity")
/**
 * Winter forecast workspace: the Severe shell pattern (surface switcher over
 * a full height map) with a tabbed toolbar underneath. Time windows, layers,
 * and categories live in the toolbar; discussion opens full width or beside
 * the map; the storm timeline is its own surface. State is local to this
 * prototype and autosaves on this device. Cloud saving is not built here.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  blankWinterState, buildWinterExportSvg, exampleWinterState, findCategory, findLayer, findWindow,
  newWinterId, parseWinterImport, resolveWindowPolygons, starterWinterState,
  type WinterCategory, type WinterLayer, type WinterState, type WinterTool, type WinterWindow,
} from './winterModel';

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

const STORAGE_KEY = 'gfc-winter-prototype-v1';

/** Reads the locally autosaved Winter state, falling back to the example storm. */
const readStoredState = (): WinterState => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = parseWinterImport(JSON.parse(raw));
      if (parsed) return parsed;
    }
  } catch {
    // Storage can be unavailable. The example storm is the fallback.
  }
  return exampleWinterState();
};

/** Downloads text content as a file from the browser. */
const downloadFile = (name: string, content: string, type: string): void => {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
};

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
  const [state, setState] = useState<WinterState>(readStoredState);
  const [surface, setSurface] = useState<WinterSurface>('map');
  const [tool, setTool] = useState<WinterTool>('select');
  const [selectedPolygonId, setSelectedPolygonId] = useState<string | null>(null);
  const [autosaveLabel, setAutosaveLabel] = useState('Autosaved on this device');
  const [cloudMeta, setCloudMeta] = useState('Saved to cloud Sat 09:12');
  const [notice, setNotice] = useState<string | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);

  const layout = useDiscussionLayoutChoice();
  const panel = useResizableDiscussionPanel();
  const undoStack = useRef<string[]>([]);
  const redoStack = useRef<string[]>([]);
  const noticeTimer = useRef<number | null>(null);
  const saveTimer = useRef<number | null>(null);
  const firstSave = useRef(true);

  useEffect(() => {
    trackEvent('winter_workspace_opened', 'winter');
  }, []);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4200);
  }, []);

  // Local autosave for the prototype. It writes the whole Winter state to this
  // device only; no backend is involved.
  useEffect(() => {
    if (firstSave.current) {
      firstSave.current = false;
      return undefined;
    }
    setAutosaveLabel('Saving on this device');
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Storage can be unavailable. The in page state still works.
      }
      const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setAutosaveLabel(`Autosaved on this device · ${time}`);
    }, 450);
    saveTimer.current = timer;
    return () => window.clearTimeout(timer);
  }, [state]);

  const activeWindow = findWindow(state, state.activeWindowId) ?? state.windows[0];
  const selectedLayer = findLayer(state, state.selectedLayerId) ?? state.layers[0];
  const selectedPolygon = state.polygons.find((p) => p.id === selectedPolygonId) ?? null;

  const displayWindows = useMemo(() => {
    const compare = state.compareIds
      .map((id) => state.windows.find((w) => w.id === id))
      .filter((w): w is NonNullable<typeof w> => Boolean(w));
    if (compare.length > 1) return compare;
    return activeWindow ? [activeWindow] : [];
  }, [state.compareIds, state.windows, activeWindow]);

  const mutate = useCallback((update: (current: WinterState) => WinterState) => {
    setState((current) => update(current));
  }, []);

  const commitPolygons = useCallback((next: WinterState['polygons']) => {
    setState((current) => {
      undoStack.current = [...undoStack.current, JSON.stringify(current.polygons)].slice(-50);
      redoStack.current = [];
      return { ...current, polygons: next };
    });
    setHistoryVersion((v) => v + 1);
  }, []);

  const undo = useCallback(() => {
    const previous = undoStack.current.pop();
    if (!previous) return;
    setState((current) => {
      redoStack.current = [...redoStack.current, JSON.stringify(current.polygons)];
      return { ...current, polygons: JSON.parse(previous) as WinterState['polygons'] };
    });
    setHistoryVersion((v) => v + 1);
  }, []);

  const redo = useCallback(() => {
    const next = redoStack.current.pop();
    if (!next) return;
    setState((current) => {
      undoStack.current = [...undoStack.current, JSON.stringify(current.polygons)];
      return { ...current, polygons: JSON.parse(next) as WinterState['polygons'] };
    });
    setHistoryVersion((v) => v + 1);
  }, []);

  // The version counter changes on every history move, so these reads are
  // recomputed on the render that follows an undo, redo, or edit.
  const canUndoPolygons = historyVersion >= 0 && undoStack.current.length > 0;
  const canRedoPolygons = historyVersion >= 0 && redoStack.current.length > 0;

  const handleSelectWindow = useCallback((id: string) => {
    setState((current) => ({
      ...current,
      activeWindowId: id,
      compareIds: current.compareIds.includes(id) ? current.compareIds : [id],
    }));
    setSelectedPolygonId(null);
  }, []);

  const handleToggleCompare = useCallback((id: string, checked: boolean) => {
    setState((current) => {
      let compareIds = current.compareIds;
      if (checked) {
        if (compareIds.length >= 3) return current;
        if (!compareIds.includes(id)) compareIds = [...compareIds, id];
      } else {
        compareIds = compareIds.filter((entry) => entry !== id);
        if (compareIds.length === 0) compareIds = [current.activeWindowId ?? id];
      }
      return { ...current, compareIds, activeWindowId: current.activeWindowId ?? id };
    });
  }, []);

  const handleAddWindow = useCallback((input: { name: string; kind: 'Period' | 'Event'; startISO: string; endISO: string }) => {
    const win = { id: newWinterId('w'), ...input };
    setState((current) => ({
      ...current,
      windows: [...current.windows, win],
      activeWindowId: win.id,
      compareIds: [win.id],
    }));
    showNotice(`Window ${win.name} added. Draw on it from the map tools.`);
  }, [showNotice]);

  const handleSelectLayer = useCallback((id: string) => {
    setState((current) => {
      const layer = current.layers.find((l) => l.id === id);
      return {
        ...current,
        selectedLayerId: id,
        drawCategoryId: layer?.categories[0]?.id ?? null,
      };
    });
  }, []);

  const handleSelectDrawCategory = useCallback((id: string) => {
    setState((current) => ({ ...current, drawCategoryId: id }));
  }, []);

  const handleToggleLayerVisible = useCallback((id: string) => {
    mutate((current) => ({
      ...current,
      layers: current.layers.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)),
    }));
  }, [mutate]);

  const handleMoveLayer = useCallback((id: string, dir: -1 | 1) => {
    mutate((current) => {
      const index = current.layers.findIndex((l) => l.id === id);
      const target = index + dir;
      if (index < 0 || target < 0 || target >= current.layers.length) return current;
      const layers = [...current.layers];
      const [moved] = layers.splice(index, 1);
      layers.splice(target, 0, moved);
      return { ...current, layers };
    });
  }, [mutate]);

  const handleAddLayer = useCallback(() => {
    const layer: WinterLayer = {
      id: newWinterId('l'),
      name: `New snow layer ${state.layers.length + 1}`,
      hazard: 'Snow',
      style: 'Categorical',
      unit: 'amount',
      visible: true,
      categories: [
        { id: newWinterId('c'), label: '1 to 3', color: '#93c5fd', min: 1, max: 3 },
        { id: newWinterId('c'), label: '3 to 6', color: '#3b82f6', min: 3, max: 6 },
      ],
    };
    setState((current) => ({
      ...current,
      layers: [...current.layers, layer],
      selectedLayerId: layer.id,
      drawCategoryId: layer.categories[0].id,
    }));
    showNotice('Layer added. Rename it in the Layers tab, then edit its categories.');
  }, [showNotice, state.layers.length]);

  const handleRenameLayer = useCallback((name: string) => {
    mutate((current) => ({
      ...current,
      layers: current.layers.map((l) => (l.id === current.selectedLayerId ? { ...l, name } : l)),
    }));
  }, [mutate]);

  const handleLayerKindChange = useCallback((patch: Partial<Pick<WinterLayer, 'hazard' | 'style'>>) => {
    mutate((current) => ({
      ...current,
      layers: current.layers.map((l) => {
        if (l.id !== current.selectedLayerId) return l;
        const style = patch.style ?? l.style;
        return { ...l, ...patch, unit: style === 'Probabilistic' ? 'percent' : 'amount' };
      }),
    }));
  }, [mutate]);

  const handleUpdateCategory = useCallback((categoryId: string, patch: Partial<WinterCategory>) => {
    mutate((current) => ({
      ...current,
      layers: current.layers.map((l) => (l.id === current.selectedLayerId
        ? { ...l, categories: l.categories.map((c) => (c.id === categoryId ? { ...c, ...patch } : c)) }
        : l)),
    }));
  }, [mutate]);

  const handleAddCategory = useCallback(() => {
    mutate((current) => {
      const layer = current.layers.find((l) => l.id === current.selectedLayerId);
      if (!layer) return current;
      const category: WinterCategory = layer.style === 'Probabilistic'
        ? { id: newWinterId('c'), label: 'New threshold', color: '#60a5fa', min: 10, max: 30 }
        : { id: newWinterId('c'), label: 'New band', color: '#60a5fa', min: 0, max: 1 };
      return {
        ...current,
        drawCategoryId: category.id,
        layers: current.layers.map((l) => (l.id === layer.id ? { ...l, categories: [...l.categories, category] } : l)),
      };
    });
  }, [mutate]);

  const handleDeleteCategory = useCallback((categoryId: string) => {
    mutate((current) => ({
      ...current,
      layers: current.layers.map((l) => (l.id === current.selectedLayerId
        ? { ...l, categories: l.categories.filter((c) => c.id !== categoryId) }
        : l)),
      drawCategoryId: current.drawCategoryId === categoryId ? null : current.drawCategoryId,
    }));
  }, [mutate]);

  const handleUnitsChange = useCallback((units: WinterState['units']) => {
    mutate((current) => ({ ...current, units }));
  }, [mutate]);

  const handleSelectPolygon = useCallback((id: string | null) => {
    setSelectedPolygonId(id);
    if (!id) return;
    setState((current) => {
      const polygon = current.polygons.find((p) => p.id === id);
      if (!polygon) return current;
      return { ...current, selectedLayerId: polygon.layerId, drawCategoryId: polygon.categoryId };
    });
  }, []);

  const handleDrawn = useCallback((geometry: Polygon) => {
    const layer = selectedLayer;
    const category = findCategory(layer, state.drawCategoryId) ?? layer?.categories[0];
    const win = activeWindow;
    if (!layer || !category || !win) {
      showNotice('Add a window, a layer, and a category before drawing.');
      return;
    }
    const polygon = {
      id: newWinterId('p'),
      windowId: win.id,
      layerId: layer.id,
      categoryId: category.id,
      label: `${category.label} area`,
      geometry,
    };
    commitPolygons([...state.polygons, polygon]);
    setSelectedPolygonId(polygon.id);
    showNotice(`Polygon added to ${win.name} on ${layer.name}.`);
  }, [activeWindow, commitPolygons, selectedLayer, showNotice, state.drawCategoryId, state.polygons]);

  const handleModified = useCallback((id: string, geometry: Polygon) => {
    commitPolygons(state.polygons.map((p) => (p.id === id ? { ...p, geometry } : p)));
  }, [commitPolygons, state.polygons]);

  const handleDeletePolygon = useCallback((id: string) => {
    commitPolygons(state.polygons.filter((p) => p.id !== id));
    setSelectedPolygonId((current) => (current === id ? null : current));
    showNotice('Polygon deleted. Undo is in the map tools.');
  }, [commitPolygons, showNotice, state.polygons]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedPolygonId) handleDeletePolygon(selectedPolygonId);
  }, [handleDeletePolygon, selectedPolygonId]);

  const handleAddTimelineEntry = useCallback((time: string, text: string, windowId: string | null) => {
    mutate((current) => ({
      ...current,
      timeline: [...current.timeline, { id: newWinterId('t'), time, text, windowId }],
    }));
    const linked = windowId ? state.windows.find((w) => w.id === windowId) : undefined;
    showNotice(linked ? `Timeline entry added and linked to ${linked.name}.` : 'Timeline entry added. It is not linked to a window.');
  }, [mutate, showNotice, state.windows]);

  const handleExportJson = useCallback(() => {
    downloadFile('winter-forecast.json', JSON.stringify({
      format: 'gfc-winter-prototype', version: 1, exportedAt: new Date().toISOString(), ...state,
    }, null, 2), 'application/json');
    showNotice('Winter JSON downloaded.');
  }, [showNotice, state]);

  const handleExportImage = useCallback(() => {
    const svg = buildWinterExportSvg(state);
    if (!svg) {
      showNotice('Name a window first. Image export needs an active window.');
      return;
    }
    downloadFile('winter-map.svg', svg, 'image/svg+xml');
    showNotice('Map image downloaded as SVG, with the legend built from your categories.');
  }, [showNotice, state]);

  const handleImportFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseWinterImport(JSON.parse(String(reader.result)));
        if (!parsed) throw new Error('shape');
        undoStack.current = [];
        redoStack.current = [];
        setSelectedPolygonId(null);
        setState(parsed);
        showNotice(`JSON imported. ${parsed.windows.length} windows and ${parsed.layers.length} layers loaded.`);
      } catch {
        showNotice('That file does not look like a Winter forecast. It needs windows, layers, and polygons.');
      }
    };
    reader.readAsText(file);
  }, [showNotice]);

  const handleClearLocal = useCallback(() => {
    undoStack.current = [];
    redoStack.current = [];
    setSelectedPolygonId(null);
    setTool('select');
    setState(blankWinterState(state.units));
    showNotice('Local prototype data cleared. This is the first visit view.');
  }, [showNotice, state.units]);

  const handleLoadExample = useCallback(() => {
    undoStack.current = [];
    redoStack.current = [];
    setSelectedPolygonId(null);
    setState(exampleWinterState());
    showNotice('Example storm loaded.');
  }, [showNotice]);

  const handleCreateFirst = useCallback(() => {
    undoStack.current = [];
    redoStack.current = [];
    setSelectedPolygonId(null);
    setState(starterWinterState(state.units));
    showNotice('First window created. Pick Draw on the map and click to place points.');
  }, [showNotice, state.units]);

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
            onCloudSave={() => showNotice('Cloud save is Premium, so this prototype does not save to the cloud. Local autosave and JSON export still work.')}
            onCloudOpen={() => showNotice('Cloud copy opened in this prototype. Opening cloud copies stays available after Premium lapses.')}
            onCloudExport={handleExportJson}
            onCloudDelete={() => {
              setCloudMeta('Deleted in this prototype. Local work is untouched.');
              showNotice('Cloud copy deleted in this prototype. Deleting stays available after Premium lapses, and your local forecast is untouched.');
            }}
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
