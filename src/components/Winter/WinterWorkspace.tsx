/**
 * Winter forecast workspace: the Severe-style shell for snow and ice forecasts.
 * A surface switcher (Map, Discussion, Review) sits above a full-width map with
 * floating map tools, a legend, and a bottom tabbed toolbar. The map stays
 * mounted while another surface shows, so it keeps its view. Data lives in
 * `useWinterForecast` and is saved only in this browser.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type OLMap from 'ol/Map';
import type { Polygon } from 'geojson';
import { ClipboardCheck, FileText, Map as MapIcon, MousePointer2, PenLine, Redo2, Trash2, Undo2 } from 'lucide-react';
import { trackEvent } from '../../lib/telemetry/events';
import { handleTablistKeyDown } from '../../utils/tablistKeyboard';
import { Button } from '../ui/button';
import { WinterMap } from './WinterMap';
import { WinterToolbar, defaultSnowLayer, defaultWindowAt, type WinterToolbarTab } from './WinterToolbar';
import { WinterDiscussion, WinterReview } from './WinterSurfaces';
import { buildWinterLegend, exportWinterMapPng, winterForecastJson } from './winterExport';
import { useWinterForecast } from './useWinterForecast';
import {
  emptyWinterForecast,
  formatWindowSpan,
  makeWinterId,
  normalizeWinterForecast,
  sampleWinterForecast,
  visibleShapesForWindow,
} from './winterModel';
import './Winter.css';

type WinterSurface = 'map' | 'discussion' | 'review';
type WinterTool = 'select' | 'draw';

const SURFACES: ReadonlyArray<{ id: WinterSurface; label: string; icon: typeof MapIcon }> = [
  { id: 'map', label: 'Map', icon: MapIcon },
  { id: 'discussion', label: 'Discussion', icon: FileText },
  { id: 'review', label: 'Review / Export', icon: ClipboardCheck },
];

const downloadBlob = (blob: Blob, name: string): void => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));

/** The first-visit card: what to do first, with no preset products. */
const EmptyState: React.FC<{
  onAddWindow: () => void;
  onAddLayer: () => void;
  onExample: () => void;
  onImport: () => void;
}> = ({ onAddWindow, onAddLayer, onExample, onImport }) => (
  <section className="winter-empty" aria-label="Start a winter forecast">
    <p className="winter-empty__kicker">First visit</p>
    <h2 className="winter-empty__title">Start your winter forecast</h2>
    <p className="winter-empty__body">
      Name a time window, add a snow or ice layer, then draw. Nothing is preset: you choose the windows,
      categories, colours and ranges. Your forecast saves in this browser as you go.
    </p>
    <div className="winter-empty__actions">
      <Button type="button" onClick={onAddWindow}>Add a time window</Button>
      <Button type="button" variant="outline" onClick={onAddLayer}>Start with a snow layer</Button>
      <Button type="button" variant="ghost" onClick={onExample}>Load example</Button>
      <Button type="button" variant="ghost" onClick={onImport}>Import JSON</Button>
    </div>
  </section>
);

export const WinterWorkspace: React.FC = () => {
  const { forecast, dispatch, replace, undo, redo, canUndo, canRedo, saved } = useWinterForecast();
  const [surface, setSurface] = useState<WinterSurface>('map');
  const [toolbarTab, setToolbarTab] = useState<WinterToolbarTab>('draw');
  const [tool, setTool] = useState<WinterTool>('select');
  const [windowId, setWindowId] = useState<string | null>(null);
  const [compareOn, setCompareOn] = useState(false);
  const [compareWindowId, setCompareWindowId] = useState<string | null>(null);
  const [layerId, setLayerId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [shapeId, setShapeId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState('');
  const mapRef = useRef<OLMap | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    trackEvent('winter_workspace_opened', 'winter');
  }, []);

  // Selections can point at items that undo or import just removed; fall back to the first item.
  const activeWindow = forecast.windows.find((w) => w.id === windowId) ?? forecast.windows[0] ?? null;
  const activeLayer = forecast.layers.find((l) => l.id === layerId) ?? forecast.layers[0] ?? null;
  const activeCategory = activeLayer?.categories.find((c) => c.id === categoryId) ?? activeLayer?.categories[0] ?? null;
  const activeShape = forecast.shapes.find((s) => s.id === shapeId) ?? null;
  const compareWindow = forecast.windows.find((w) => w.id === compareWindowId) ?? forecast.windows[1] ?? forecast.windows[0] ?? null;
  const activeWindowId = activeWindow?.id ?? null;
  const drawLayerId = activeLayer?.id ?? null;
  const drawCategoryId = activeCategory?.id ?? null;
  const drawTarget = useMemo(
    () => (drawLayerId && drawCategoryId ? { layerId: drawLayerId, categoryId: drawCategoryId } : null),
    [drawLayerId, drawCategoryId],
  );
  const isEmpty = forecast.windows.length === 0 && forecast.layers.length === 0;
  const shapeCount = activeWindowId ? visibleShapesForWindow(forecast, activeWindowId).length : 0;

  const handleDrawn = useCallback(
    (polygon: Polygon) => {
      if (!drawTarget || !activeWindowId) return;
      dispatch({
        type: 'addShape',
        shape: { id: makeWinterId('s'), windowId: activeWindowId, layerId: drawTarget.layerId, categoryId: drawTarget.categoryId, polygon },
      });
    },
    [activeWindowId, dispatch, drawTarget],
  );
  const handleModified = useCallback((id: string, polygon: Polygon) => dispatch({ type: 'updateShapePolygon', id, polygon }), [dispatch]);
  const handleSelectShape = useCallback((id: string | null) => setShapeId(id), []);
  const handleMapReady = useCallback((map: OLMap | null) => {
    mapRef.current = map;
  }, []);

  const deleteShape = useCallback(() => {
    if (!activeShape) return;
    dispatch({ type: 'removeShape', id: activeShape.id });
    setShapeId(null);
  }, [activeShape, dispatch]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !isTyping(event.target) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && tool === 'select' && activeShape && !isTyping(event.target)) {
        event.preventDefault();
        deleteShape();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [tool, activeShape, deleteShape, undo, redo]);

  const resetSelection = (): void => {
    setWindowId(null);
    setLayerId(null);
    setCategoryId(null);
    setShapeId(null);
    setTool('select');
  };

  const addWindow = (): void => {
    const next = defaultWindowAt(forecast);
    dispatch({ type: 'addWindow', window: next });
    setWindowId(next.id);
  };

  const addSnowLayer = (): void => {
    const layer = defaultSnowLayer();
    dispatch({ type: 'addLayer', layer });
    setLayerId(layer.id);
    setCategoryId(layer.categories[0]?.id ?? null);
  };

  const loadExample = (): void => {
    replace(sampleWinterForecast());
    resetSelection();
    setToolbarTab('draw');
    setNotice('Example loaded. Undo returns to your previous forecast.');
  };

  const clearForecast = (): void => {
    if (!window.confirm('Clear this winter forecast from this browser? Undo can bring it back.')) return;
    replace(emptyWinterForecast());
    resetSelection();
    setNotice('Forecast cleared. Undo restores it.');
  };

  const importFile = async (file: File): Promise<void> => {
    try {
      const parsed = normalizeWinterForecast(JSON.parse(await file.text()));
      if (!parsed) {
        setNotice('That file is not a Winter forecast.');
        return;
      }
      replace(parsed);
      resetSelection();
      setNotice('Forecast imported. Undo returns to your previous forecast.');
    } catch {
      setNotice('That file could not be read as JSON.');
    }
  };

  const exportJson = (): void => {
    downloadBlob(new Blob([winterForecastJson(forecast)], { type: 'application/json' }), 'winter-forecast.json');
    trackEvent('forecast_exported', 'winter-json');
    setNotice('Forecast JSON downloaded.');
  };

  const exportPng = async (): Promise<void> => {
    const map = mapRef.current;
    if (!map) {
      setNotice('The map is not ready yet. Try again in a moment.');
      return;
    }
    setExporting(true);
    try {
      const blob = await exportWinterMapPng(map, forecast, activeWindow);
      downloadBlob(blob, 'winter-forecast.png');
      trackEvent('forecast_exported', 'winter-png');
      setNotice('Map image downloaded with its legend.');
    } catch {
      setNotice('The image could not be made in this browser.');
    } finally {
      setExporting(false);
    }
  };

  const legendRows = buildWinterLegend(forecast);
  const hint = tool === 'draw'
    ? 'Click to add points. Click the first point or press Enter to close. Esc cancels.'
    : activeShape
      ? 'Drag a corner to reshape the selected shape. Delete removes it.'
      : 'Select a shape to edit it. Choose a layer and category on the Draw tab to draw.';

  const mapOverlays = (
    <>
      <div className="winter-map-tools" role="toolbar" aria-label="Map tools">
        <Button type="button" variant="ghost" size="sm" aria-pressed={tool === 'select'} onClick={() => setTool('select')}>
          <MousePointer2 aria-hidden="true" />Select
        </Button>
        <Button type="button" variant="ghost" size="sm" aria-pressed={tool === 'draw'} disabled={!drawTarget} onClick={() => setTool('draw')}>
          <PenLine aria-hidden="true" />Draw
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={!activeShape} onClick={deleteShape}>
          <Trash2 aria-hidden="true" />Delete
        </Button>
        <span className="winter-map-tools__divider" aria-hidden="true" />
        <Button type="button" variant="ghost" size="sm" aria-label="Undo" disabled={!canUndo} onClick={undo}><Undo2 aria-hidden="true" /></Button>
        <Button type="button" variant="ghost" size="sm" aria-label="Redo" disabled={!canRedo} onClick={redo}><Redo2 aria-hidden="true" /></Button>
        <span className="winter-map-tools__divider" aria-hidden="true" />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={compareOn}
          disabled={forecast.windows.length < 2}
          onClick={() => setCompareOn((on) => !on)}
        >
          Compare windows
        </Button>
      </div>
      <p className="winter-map-hint">{hint}</p>
      <div className="winter-map-badge" aria-live="polite">
        {activeWindow ? (
          <>
            <strong>{activeWindow.name}</strong> · {formatWindowSpan(activeWindow)} · {shapeCount} {shapeCount === 1 ? 'shape' : 'shapes'}
            {activeShape ? <span className="winter-muted"> · Selected shape</span> : null}
          </>
        ) : (
          'No time window yet'
        )}
      </div>
      {legendRows.length > 0 ? (
        <div className="winter-legend" aria-label="Legend">
          <p className="winter-legend__title">Legend · {forecast.units === 'cm' ? 'centimetres' : 'inches'}</p>
          {forecast.layers.filter((l) => l.visible).map((layer) => (
            <div key={layer.id} className="winter-legend__layer">
              <p className="winter-legend__name">{layer.name}</p>
              {layer.categories.map((c) => {
                const row = legendRows.find((r) => r.layer === layer.name && r.label === c.label);
                return (
                  <div key={c.id} className="winter-legend__row">
                    <span className="winter-swatch" style={{ background: c.color }} aria-hidden="true" />
                    <span>{c.label}</span>
                    <span className="winter-muted">{row?.range}</span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}
      <div className="winter-unofficial" aria-hidden="true">Unofficial forecast · not for safety decisions</div>
      {isEmpty ? (
        <EmptyState onAddWindow={addWindow} onAddLayer={addSnowLayer} onExample={loadExample} onImport={() => fileRef.current?.click()} />
      ) : null}
    </>
  );

  return (
    <div className="winter-workspace" data-testid="winter-workspace" data-surface={surface}>
      <div className="winter-workspace__bar">
        <div className="winter-workspace__tabs" role="tablist" aria-label="Winter forecast workspace" onKeyDown={handleTablistKeyDown}>
          {SURFACES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              className="winter-workspace__tab"
              title={label}
              tabIndex={surface === id ? 0 : -1}
              aria-selected={surface === id}
              onClick={() => setSurface(id)}
            >
              <Icon className="winter-workspace__tabIcon" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <p className="winter-workspace__status" role="status">
          {saved ? 'Saved in this browser' : 'Not saved: this browser is blocking storage'}
          {notice ? <span className="winter-workspace__notice"> · {notice}</span> : null}
        </p>
      </div>

      <div className="winter-workspace__content">
        <div
          className={`winter-workspace__map${surface === 'map' ? '' : ' is-offscreen'}`}
          aria-hidden={surface !== 'map'}
          inert={surface === 'map' ? undefined : true}
        >
          <div className={`winter-stage${compareOn ? ' winter-stage--compare' : ''}`}>
            <WinterMap
              forecast={forecast}
              windowId={activeWindowId}
              label={`Winter map${activeWindow ? `: ${activeWindow.name}` : ''}`}
              interactive
              tool={tool}
              selectedShapeId={activeShape?.id ?? null}
              drawTarget={drawTarget}
              onDrawn={handleDrawn}
              onModified={handleModified}
              onSelectShape={handleSelectShape}
              onMapReady={handleMapReady}
            >
              {mapOverlays}
            </WinterMap>
            {compareOn ? (
              <WinterMap
                forecast={forecast}
                windowId={compareWindow?.id ?? null}
                label={`Compare map${compareWindow ? `: ${compareWindow.name}` : ''}`}
                interactive={false}
                tool="select"
                selectedShapeId={null}
                drawTarget={null}
              >
                <div className="winter-compare-picker">
                  <label>
                    Compare window
                    <select
                      className="winter-field"
                      value={compareWindow?.id ?? ''}
                      onChange={(event) => setCompareWindowId(event.target.value)}
                    >
                      {forecast.windows.map((w) => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {compareWindow ? (
                  <div className="winter-map-badge">
                    <strong>{compareWindow.name}</strong> · {formatWindowSpan(compareWindow)}
                  </div>
                ) : null}
              </WinterMap>
            ) : null}
          </div>
          <WinterToolbar
            forecast={forecast}
            dispatch={dispatch}
            windowId={activeWindowId}
            layerId={drawLayerId}
            categoryId={drawCategoryId}
            onWindowId={setWindowId}
            onLayerId={(id) => {
              setLayerId(id);
              const next = forecast.layers.find((l) => l.id === id);
              setCategoryId(next?.categories[0]?.id ?? null);
            }}
            onCategoryId={setCategoryId}
            tab={toolbarTab}
            onTabChange={setToolbarTab}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={undo}
            onRedo={redo}
            onImport={() => fileRef.current?.click()}
            onExportJson={exportJson}
            onLoadExample={loadExample}
            onClear={clearForecast}
            shapeSelected={activeShape !== null}
            onDeleteShape={deleteShape}
          />
        </div>

        {surface === 'discussion' ? <WinterDiscussion forecast={forecast} dispatch={dispatch} /> : null}
        {surface === 'review' ? (
          <WinterReview forecast={forecast} exporting={exporting} onExportPng={exportPng} onExportJson={exportJson} />
        ) : null}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void importFile(file);
        }}
      />
    </div>
  );
};


export default WinterWorkspace;
