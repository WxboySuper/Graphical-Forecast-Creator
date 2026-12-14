/**
 * Winter forecast workspace shell: coordinates local autosave, undo/redo history,
 * time windows, snow/ice layers, custom categories, polygon drawing, storm timeline,
 * inline discussion, empty first-visit onboarding, and map image export.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Polygon } from 'geojson';
import { trackEvent } from '../../lib/telemetry/events';
import { WinterCompareGrid } from './WinterCompareGrid';
import { WinterMap } from './WinterMap';
import { WinterExportModal, WinterSaveModal } from './WinterModals';
import { WinterRail } from './WinterRail';
import {
  downloadWinterJson,
  getActiveLayer,
  getActiveWindow,
  isValidWinterState,
  loadWinterState,
  saveWinterState,
} from './winterPersistence';
import {
  createEmptyWinterState,
  createSampleWinterState,
  createStarterLayer,
  createStarterWindow,
  createWinterId,
} from './winterSampleData';
import type {
  WinterCategory,
  WinterForecastState,
  WinterLayerMode,
  WinterLayerType,
  WinterMapTool,
  WinterRailTab,
  WinterSubscriptionState,
  WinterUnits,
  WinterWindowKind,
} from './winterTypes';
import './Winter.css';

export const WinterWorkspace: React.FC = () => {
  const [state, setState] = useState<WinterForecastState>(() => loadWinterState() ?? createEmptyWinterState());
  const [railOpen, setRailOpen] = useState(true);
  const [tab, setTab] = useState<WinterRailTab>('forecast');
  const [tool, setTool] = useState<WinterMapTool>('select');
  const [selectedPolygonId, setSelectedPolygonId] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [autosaveLabel, setAutosaveLabel] = useState('Saved locally');

  // Empty first-visit form state
  const [emptyName, setEmptyName] = useState('Round 1: Friday Snowfall');
  const [emptyKind, setEmptyKind] = useState<WinterWindowKind>('period');
  const [emptySpan, setEmptySpan] = useState('Fri 12Z – Sat 06Z');

  // Undo/redo over window/polygon geometry edits (kept in refs to avoid nested setState updaters)
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const windowsRef = useRef(state.windows);
  windowsRef.current = state.windows;
  const historyRef = useRef<{ past: WinterForecastState['windows'][]; future: WinterForecastState['windows'][] }>({
    past: [],
    future: [],
  });
  const mapCaptureRef = useRef<(() => HTMLCanvasElement | null) | null>(null);

  const syncHistoryCounts = useCallback((): void => {
    setUndoCount(historyRef.current.past.length);
    setRedoCount(historyRef.current.future.length);
  }, []);

  const resetHistory = useCallback((): void => {
    historyRef.current = { past: [], future: [] };
    syncHistoryCounts();
  }, [syncHistoryCounts]);

  useEffect(() => {
    trackEvent('winter_workspace_opened', 'winter');
  }, []);

  // Local autosave whenever Winter state changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveWinterState(state);
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      setAutosaveLabel(`Saved ${hh}:${mm}`);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [state]);

  const activeWindow = getActiveWindow(state);
  const activeLayer = getActiveLayer(activeWindow);

  const commitWindows = useCallback((updater: (windows: WinterForecastState['windows']) => WinterForecastState['windows']) => {
    historyRef.current.past = [...historyRef.current.past.slice(-30), windowsRef.current];
    historyRef.current.future = [];
    syncHistoryCounts();
    setState((prev) => ({ ...prev, windows: updater(prev.windows) }));
  }, [syncHistoryCounts]);

  const handleUndo = useCallback(() => {
    const { past, future } = historyRef.current;
    const previous = past[past.length - 1];
    if (!previous) return;
    historyRef.current = { past: past.slice(0, -1), future: [...future, windowsRef.current] };
    syncHistoryCounts();
    setState((curr) => ({ ...curr, windows: previous }));
    setSelectedPolygonId(null);
  }, [syncHistoryCounts]);

  const handleRedo = useCallback(() => {
    const { past, future } = historyRef.current;
    const next = future[future.length - 1];
    if (!next) return;
    historyRef.current = { past: [...past, windowsRef.current], future: future.slice(0, -1) };
    syncHistoryCounts();
    setState((curr) => ({ ...curr, windows: next }));
    setSelectedPolygonId(null);
  }, [syncHistoryCounts]);

  const handleAddWindow = (name: string, kind: WinterWindowKind, span: string): void => {
    const newWin = createStarterWindow(name, kind, span);
    setState((prev) => ({
      ...prev,
      activeWindowId: newWin.id,
      windows: [...prev.windows, newWin],
    }));
    setSelectedPolygonId(null);
  };

  const handleDeleteWindow = (windowId: string): void => {
    setState((prev) => {
      const remaining = prev.windows.filter((win) => win.id !== windowId);
      const nextActive = prev.activeWindowId === windowId ? (remaining[0]?.id ?? null) : prev.activeWindowId;
      return { ...prev, windows: remaining, activeWindowId: nextActive };
    });
    setSelectedPolygonId(null);
  };

  const handleSelectLayer = (layerId: string): void => {
    if (!activeWindow) return;
    setState((prev) => ({
      ...prev,
      windows: prev.windows.map((win) => (win.id === activeWindow.id ? { ...win, activeLayerId: layerId } : win)),
    }));
    setSelectedPolygonId(null);
  };

  const handleToggleLayerVisibility = (layerId: string): void => {
    if (!activeWindow) return;
    setState((prev) => ({
      ...prev,
      windows: prev.windows.map((win) => (
        win.id === activeWindow.id
          ? {
              ...win,
              layers: win.layers.map((layer) => (layer.id === layerId ? { ...layer, visible: !layer.visible } : layer)),
            }
          : win
      )),
    }));
  };

  const handleMoveLayer = (layerId: string, direction: -1 | 1): void => {
    if (!activeWindow) return;
    setState((prev) => ({
      ...prev,
      windows: prev.windows.map((win) => {
        if (win.id !== activeWindow.id) return win;
        const idx = win.layers.findIndex((layer) => layer.id === layerId);
        const target = idx + direction;
        if (idx < 0 || target < 0 || target >= win.layers.length) return win;
        const nextLayers = [...win.layers];
        const [moved] = nextLayers.splice(idx, 1);
        nextLayers.splice(target, 0, moved);
        return { ...win, layers: nextLayers };
      }),
    }));
  };

  const handleAddLayer = (name: string, type: WinterLayerType, mode: WinterLayerMode): void => {
    if (!activeWindow) return;
    const newLayer = createStarterLayer(name, type, mode);
    setState((prev) => ({
      ...prev,
      windows: prev.windows.map((win) => (
        win.id === activeWindow.id
          ? { ...win, activeLayerId: newLayer.id, layers: [newLayer, ...win.layers] }
          : win
      )),
    }));
    setSelectedPolygonId(null);
  };

  const handleDeleteLayer = (layerId: string): void => {
    if (!activeWindow) return;
    setState((prev) => ({
      ...prev,
      windows: prev.windows.map((win) => {
        if (win.id !== activeWindow.id) return win;
        const remaining = win.layers.filter((layer) => layer.id !== layerId);
        return {
          ...win,
          layers: remaining,
          activeLayerId: win.activeLayerId === layerId ? (remaining[0]?.id ?? null) : win.activeLayerId,
        };
      }),
    }));
    setSelectedPolygonId(null);
  };

  const updateActiveLayer = (updater: (layer: NonNullable<typeof activeLayer>) => NonNullable<typeof activeLayer>): void => {
    if (!activeWindow || !activeLayer) return;
    setState((prev) => ({
      ...prev,
      windows: prev.windows.map((win) => (
        win.id === activeWindow.id
          ? { ...win, layers: win.layers.map((layer) => (layer.id === activeLayer.id ? updater(layer) : layer)) }
          : win
      )),
    }));
  };

  const handleSelectCategory = (categoryId: string): void => {
    updateActiveLayer((layer) => ({ ...layer, activeCategoryId: categoryId }));
  };

  const handleUpdateCategory = (categoryId: string, patch: Partial<WinterCategory>): void => {
    updateActiveLayer((layer) => ({
      ...layer,
      categories: layer.categories.map((cat) => (cat.id === categoryId ? { ...cat, ...patch } : cat)),
    }));
  };

  const handleAddCategory = (): void => {
    if (!activeLayer) return;
    const palette = activeLayer.type === 'ice'
      ? ['#f0abfc', '#e879f9', '#c026d3', '#86198f']
      : ['#93c5fd', '#60a5fa', '#2563eb', '#6d28d9'];
    const newCat: WinterCategory = {
      id: createWinterId('cat'),
      label: `Custom ${activeLayer.categories.length + 1}`,
      color: palette[activeLayer.categories.length % palette.length],
      min: '',
      max: '',
    };
    updateActiveLayer((layer) => ({
      ...layer,
      activeCategoryId: newCat.id,
      categories: [...layer.categories, newCat],
    }));
  };

  const handleDeleteCategory = (categoryId: string): void => {
    updateActiveLayer((layer) => {
      const remaining = layer.categories.filter((cat) => cat.id !== categoryId);
      return {
        ...layer,
        categories: remaining,
        polygons: layer.polygons.filter((poly) => poly.categoryId !== categoryId),
        activeCategoryId: layer.activeCategoryId === categoryId ? (remaining[0]?.id ?? null) : layer.activeCategoryId,
      };
    });
  };

  const handleDrawPolygon = useCallback((geometry: Polygon): void => {
    if (!activeWindow || !activeLayer || !activeLayer.activeCategoryId) return;
    const polyId = createWinterId('poly');
    const categoryId = activeLayer.activeCategoryId;
    commitWindows((windows) => windows.map((win) => (
      win.id === activeWindow.id
        ? {
            ...win,
            layers: win.layers.map((layer) => (
              layer.id === activeLayer.id
                ? { ...layer, polygons: [...layer.polygons, { id: polyId, categoryId, geometry }] }
                : layer
            )),
          }
        : win
    )));
    setSelectedPolygonId(polyId);
    setTool('select');
  }, [activeLayer, activeWindow, commitWindows]);

  const handleModifyPolygon = useCallback((polygonId: string, geometry: Polygon): void => {
    if (!activeWindow) return;
    commitWindows((windows) => windows.map((win) => (
      win.id === activeWindow.id
        ? {
            ...win,
            layers: win.layers.map((layer) => ({
              ...layer,
              polygons: layer.polygons.map((poly) => (poly.id === polygonId ? { ...poly, geometry } : poly)),
            })),
          }
        : win
    )));
  }, [activeWindow, commitWindows]);

  const handleDeleteSelected = useCallback((): void => {
    if (!activeWindow || !selectedPolygonId) return;
    commitWindows((windows) => windows.map((win) => (
      win.id === activeWindow.id
        ? {
            ...win,
            layers: win.layers.map((layer) => ({
              ...layer,
              polygons: layer.polygons.filter((poly) => poly.id !== selectedPolygonId),
            })),
          }
        : win
    )));
    setSelectedPolygonId(null);
  }, [activeWindow, commitWindows, selectedPolygonId]);

  const handleSelectPolygon = useCallback((polyId: string | null, layerId?: string): void => {
    if (polyId && layerId && activeWindow && layerId !== activeWindow.activeLayerId) {
      setState((prev) => ({
        ...prev,
        windows: prev.windows.map((win) => (win.id === activeWindow.id ? { ...win, activeLayerId: layerId } : win)),
      }));
    }
    setSelectedPolygonId(polyId);
  }, [activeWindow]);

  const handleImportJson = (file: File): void => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as unknown;
        if (!isValidWinterState(parsed)) return;
        setState(parsed);
        resetHistory();
        setSaveModalOpen(false);
      } catch {
        // Ignore invalid files in prototype
      }
    };
    reader.readAsText(file);
  };

  const handleCreateFirstWindow = (event: React.FormEvent): void => {
    event.preventDefault();
    const newWin = createStarterWindow(
      emptyName.trim() || 'Round 1',
      emptyKind,
      emptySpan.trim() || 'Custom span',
    );
    setState((prev) => ({
      ...prev,
      activeWindowId: newWin.id,
      windows: [newWin],
    }));
    setTool('draw');
  };

  const isEmpty = state.windows.length === 0;

  return (
    <div className={`winter-workspace${railOpen ? '' : ' is-rail-closed'}`} data-testid="winter-workspace">
      <h1 className="sr-only">Winter workspace</h1>

      <WinterRail
        tab={tab}
        onTabChange={setTab}
        state={state}
        activeWindow={activeWindow}
        activeLayer={activeLayer}
        compareMode={compareMode}
        autosaveLabel={autosaveLabel}
        onToggleCompare={() => setCompareMode((prev) => !prev)}
        onSelectWindow={(windowId) => {
          setState((prev) => ({ ...prev, activeWindowId: windowId }));
          setSelectedPolygonId(null);
        }}
        onAddWindow={handleAddWindow}
        onDeleteWindow={handleDeleteWindow}
        onSelectLayer={handleSelectLayer}
        onToggleLayerVisibility={handleToggleLayerVisibility}
        onMoveLayer={handleMoveLayer}
        onAddLayer={handleAddLayer}
        onDeleteLayer={handleDeleteLayer}
        onSelectCategory={handleSelectCategory}
        onUpdateCategory={handleUpdateCategory}
        onAddCategory={handleAddCategory}
        onDeleteCategory={handleDeleteCategory}
        onAddTimelineEntry={(time, windowId, note) => {
          setState((prev) => ({
            ...prev,
            timeline: [...prev.timeline, { id: createWinterId('tl'), time, windowId, note }],
          }));
        }}
        onDeleteTimelineEntry={(entryId) => {
          setState((prev) => ({
            ...prev,
            timeline: prev.timeline.filter((entry) => entry.id !== entryId),
          }));
        }}
        onChangeDiscussion={(discussion) => setState((prev) => ({ ...prev, discussion }))}
        onChangeUnits={(units: WinterUnits) => setState((prev) => ({ ...prev, units }))}
        onOpenSaveModal={() => setSaveModalOpen(true)}
        onOpenExportModal={() => setExportModalOpen(true)}
      />

      <div className="winter-stage">
        <WinterMap
          activeWindow={activeWindow}
          activeLayer={activeLayer}
          units={state.units}
          tool={tool}
          selectedPolygonId={selectedPolygonId}
          canUndo={undoCount > 0}
          canRedo={redoCount > 0}
          railOpen={railOpen}
          onToggleRail={() => setRailOpen((open) => !open)}
          onToolChange={setTool}
          onSelectPolygon={handleSelectPolygon}
          onDrawPolygon={handleDrawPolygon}
          onModifyPolygon={handleModifyPolygon}
          onDeleteSelected={handleDeleteSelected}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onRegisterMapCapture={(fn) => { mapCaptureRef.current = fn; }}
        />

        {compareMode && !isEmpty ? (
          <WinterCompareGrid
            windows={state.windows}
            activeWindowId={activeWindow?.id ?? null}
            units={state.units}
            onFocusWindow={(windowId) => {
              setState((prev) => ({ ...prev, activeWindowId: windowId }));
              setCompareMode(false);
            }}
            onExitCompare={() => setCompareMode(false)}
          />
        ) : null}

        {isEmpty ? (
          <div className="winter-empty-overlay" data-testid="winter-empty-state">
            <form className="winter-empty-card" onSubmit={handleCreateFirstWindow}>
              <h2>Start your Winter forecast</h2>
              <p>
                Draw snow and ice forecasts your way. Name any time window, define custom categories with any thresholds, track the storm timeline, and write your discussion inline.
              </p>

              <div className="winter-segments" role="group" aria-label="Preferred units">
                <button
                  type="button"
                  className="winter-segment"
                  aria-pressed={state.units === 'us'}
                  onClick={() => setState((prev) => ({ ...prev, units: 'us' }))}
                >
                  Inches (in)
                </button>
                <button
                  type="button"
                  className="winter-segment"
                  aria-pressed={state.units === 'metric'}
                  onClick={() => setState((prev) => ({ ...prev, units: 'metric' }))}
                >
                  Metric (cm / mm)
                </button>
              </div>

              <label className="winter-field">
                <span>First time window</span>
                <input type="text" value={emptyName} onChange={(e) => setEmptyName(e.target.value)} />
              </label>

              <div className="winter-inline-form__row">
                <label className="winter-field">
                  <span>Kind</span>
                  <select value={emptyKind} onChange={(e) => setEmptyKind(e.target.value as WinterWindowKind)}>
                    <option value="period">Period</option>
                    <option value="event">Event</option>
                  </select>
                </label>
                <label className="winter-field">
                  <span>Valid span</span>
                  <input type="text" value={emptySpan} onChange={(e) => setEmptySpan(e.target.value)} />
                </label>
              </div>

              <div className="winter-modal-row">
                <button type="submit" className="winter-btn is-primary">Create window &amp; draw</button>
                <button
                  type="button"
                  className="winter-btn"
                  onClick={() => {
                    setState(createSampleWinterState(state.units));
                    resetHistory();
                  }}
                >
                  Load sample storm
                </button>
                <button type="button" className="winter-btn" onClick={() => setSaveModalOpen(true)}>
                  Import .json
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </div>

      <WinterSaveModal
        open={saveModalOpen}
        onOpenChange={setSaveModalOpen}
        state={state}
        autosaveLabel={autosaveLabel}
        onDownloadJson={() => downloadWinterJson(state)}
        onImportJson={handleImportJson}
        onResetEmpty={() => {
          setState(createEmptyWinterState(state.units));
          setCompareMode(false);
          setSelectedPolygonId(null);
          setSaveModalOpen(false);
        }}
        onLoadSample={() => {
          setState(createSampleWinterState(state.units));
          resetHistory();
          setSaveModalOpen(false);
        }}
        onChangeSubscription={(subscriptionState: WinterSubscriptionState) => setState((prev) => ({ ...prev, subscriptionState }))}
        onSaveToCloud={(name) => {
          if (state.subscriptionState === 'lapsed') return;
          setState((prev) => ({
            ...prev,
            cloudLibrary: [{ id: createWinterId('cloud'), name, updatedAt: 'Saved just now' }, ...prev.cloudLibrary],
          }));
        }}
        onOpenCloudForecast={() => {
          setState(createSampleWinterState(state.units));
          setSaveModalOpen(false);
        }}
        onDeleteCloudForecast={(id) => {
          setState((prev) => ({
            ...prev,
            cloudLibrary: prev.cloudLibrary.filter((item) => item.id !== id),
          }));
        }}
      />

      <WinterExportModal
        open={exportModalOpen}
        onOpenChange={setExportModalOpen}
        activeWindow={activeWindow}
        activeLayer={activeLayer}
        units={state.units}
        captureMapCanvas={() => mapCaptureRef.current?.() ?? null}
      />
    </div>
  );
};

export default WinterWorkspace;
