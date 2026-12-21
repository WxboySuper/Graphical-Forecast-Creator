/** Action handlers for the bottom layout. State lives in core; these only wire user intents to it. */
import { useCallback, useState } from 'react';
import type OLMap from 'ol/Map';
import type { Polygon } from 'geojson';
import { centerBoxPolygon } from '../core/mapBox';
import { trackEvent } from '../../../lib/telemetry/events';
import { downloadJsonExport } from '../core/winterExport';
import { createBlankDoc, createExampleDoc, getActiveLayer, newId, sanitizeWinterDoc } from '../core/winterModel';
import type { useWinterForecast } from '../core/useWinterForecast';
import type {
  WinterArea,
  WinterCloudState,
  WinterForecastDoc,
  WinterNotify,
  WinterTimelineEntry,
  WinterWindow,
} from '../core/winterTypes';
import type { NewWindowInput } from '../sidebar/panels/WindowsPanel';
import type { NewTimelineInput } from '../sidebar/panels/TimelinePanel';

export type Surface = 'map' | 'discussion' | 'timeline';
export type BottomTab = 'draw' | 'windows' | 'layers' | 'categories' | 'areas';

const cloneDoc = (doc: WinterForecastDoc): WinterForecastDoc => JSON.parse(JSON.stringify(doc)) as WinterForecastDoc;

interface UiSetters {
  setCompareOpen: (open: boolean) => void;
  setSurface: (surface: Surface) => void;
  setBottomTab: (tab: BottomTab) => void;
  setSaveDialogOpen: (open: boolean) => void;
}

interface Args extends UiSetters {
  controller: ReturnType<typeof useWinterForecast>;
  notify: WinterNotify;
  map: OLMap | null;
}

const showLayer = (controller: Args['controller'], layerId: string): void => {
  controller.updateDoc((previous) => ({
    ...previous,
    layers: previous.layers.map((item) => (item.id === layerId ? { ...item, visible: true } : item)),
  }));
};

/** Shared area insertion keeps both map tools on core history. */
function useAddAreaAction(controller: Args['controller']) {
  const { doc, commitAreas, selectArea } = controller;
  return useCallback((polygon: Polygon, source: string): boolean => {
    const windowId = doc.activeWindowId;
    const layer = getActiveLayer(doc);
    if (!windowId || !layer) return false;
    const categoryId = layer.activeCategoryId ?? layer.categories[0]?.id ?? null;
    const id = newId('p');
    const area: WinterArea = { id, windowId, layerId: layer.id, categoryId, geometry: polygon };
    commitAreas((areas) => [...areas, area]);
    selectArea(id);
    trackEvent('winter_area_drawn', source);
    return true;
  }, [commitAreas, doc, selectArea]);
}

function useDrawPolygonAction(controller: Args['controller'], notify: WinterNotify) {
  const { doc, setTool } = controller;
  const addArea = useAddAreaAction(controller);
  return useCallback((polygon: Polygon) => {
    if (!addArea(polygon, 'draw')) notify('Create a time window and layer first.', 'warning');
    else {
      const layer = getActiveLayer(doc);
      const category = layer?.categories.find((item) => item.id === (layer.activeCategoryId ?? layer.categories[0]?.id));
      notify(layer && category ? `Area added to ${layer.name} as ${category.label}` : `Area added to ${layer?.name ?? 'the layer'}`, 'success');
    }
    setTool('select');
  }, [addArea, doc, notify, setTool]);
}

function useDrawToolAction(args: Pick<Args, 'controller' | 'notify'> & Pick<UiSetters, 'setBottomTab'>) {
  const { controller, notify, setBottomTab } = args;
  const { doc, setTool } = controller;
  const activeLayer = getActiveLayer(doc);
  return useCallback(() => {
    if (!doc.activeWindowId || !activeLayer) {
      notify('Create a time window and layer first.', 'warning');
      setBottomTab(!doc.activeWindowId ? 'windows' : 'layers');
      return;
    }
    if (!activeLayer.visible) showLayer(controller, activeLayer.id);
    setTool('draw');
  }, [activeLayer, controller, doc.activeWindowId, notify, setBottomTab, setTool]);
}

function useBoxAction(args: Pick<Args, 'controller' | 'notify' | 'map'>) {
  const { controller, notify, map } = args;
  const { doc } = controller;
  const addArea = useAddAreaAction(controller);
  return useCallback(() => {
    const layer = getActiveLayer(doc);
    if (!doc.activeWindowId || !layer) { notify('Create a time window and layer first.', 'warning'); return; }
    if (!map) { notify('Map is still loading. Try again in a moment.', 'warning'); return; }
    const polygon = centerBoxPolygon(map);
    if (!polygon) return;
    if (!layer.visible) showLayer(controller, layer.id);
    addArea(polygon, 'box');
    notify('Area added at the center of the view', 'success');
  }, [addArea, controller, doc, map, notify]);
}

function useAreaManagementActions(controller: Args['controller'], notify: WinterNotify) {
  const { commitAreas, selectArea, selectedAreaId } = controller;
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
  const handleUpdateAreaCategory = useCallback((areaId: string, categoryId: string | null) => {
    commitAreas((areas) => areas.map((area) => (area.id === areaId ? { ...area, categoryId } : area)), `${areaId}:category`);
  }, [commitAreas]);
  const handleUpdateAreaThreshold = useCallback((areaId: string, threshold: number | null) => {
    commitAreas((areas) => areas.map((area) => (area.id === areaId ? { ...area, threshold } : area)), `${areaId}:threshold`);
  }, [commitAreas]);
  return { handleAreaModified, handleDeleteSelectedArea, handleUpdateAreaCategory, handleUpdateAreaThreshold };
}

function useAreaActions(args: Pick<Args, 'controller' | 'notify' | 'map'> & Pick<UiSetters, 'setBottomTab'>) {
  return {
    handleAreaDrawn: useDrawPolygonAction(args.controller, args.notify),
    handleDrawTool: useDrawToolAction(args),
    handleAddBox: useBoxAction(args),
    ...useAreaManagementActions(args.controller, args.notify),
  };
}

/** Windows, timeline entries and discussion text. */
function useContentActions({ controller, notify, setCompareOpen }: Pick<Args, 'controller' | 'notify'> & Pick<UiSetters, 'setCompareOpen'>) {
  const { updateDoc, selectArea, setTool, setActiveWindowId } = controller;

  const handleSelectWindow = useCallback((id: string) => {
    setCompareOpen(false);
    setActiveWindowId(id);
    selectArea(null);
  }, [selectArea, setActiveWindowId, setCompareOpen]);

  const handleAddWindow = useCallback((input: NewWindowInput) => {
    const nextWindow: WinterWindow = { id: newId('w'), ...input };
    updateDoc((previous) => ({ ...previous, windows: [...previous.windows, nextWindow], activeWindowId: nextWindow.id }));
    setCompareOpen(false);
    selectArea(null);
    setTool('select');
    trackEvent('winter_window_created', nextWindow.type);
    notify(`Created window "${nextWindow.name}"`, 'success');
  }, [notify, selectArea, setCompareOpen, setTool, updateDoc]);

  const handleAddTimelineEntry = useCallback((input: NewTimelineInput) => {
    const entry: WinterTimelineEntry = { id: newId('t'), ...input };
    updateDoc((previous) => ({ ...previous, timeline: [...previous.timeline, entry] }));
    notify('Timeline entry added', 'success');
  }, [notify, updateDoc]);

  const handleDiscussionChange = useCallback((html: string) => {
    updateDoc((previous) => (previous.discussion === html ? previous : { ...previous, discussion: html }));
  }, [updateDoc]);

  return { handleSelectWindow, handleAddWindow, handleAddTimelineEntry, handleDiscussionChange };
}

/** Sample/blank docs, JSON import/export and the simulated cloud copy. */
function useDocActions({ controller, notify, setCompareOpen, setSurface, setBottomTab, setSaveDialogOpen }: Omit<Args, 'map'>) {
  const { doc, replaceDoc } = controller;
  // Known limit, tracked in #2175: this simulated cloud copy matches the sidebar layout until the real cloud contract lands.
  const [cloudState, setCloudState] = useState<WinterCloudState>({ plan: 'active', lastCloudSave: 'Today, 2:10 PM', copyExists: true });
  const [cloudSnapshot, setCloudSnapshot] = useState<WinterForecastDoc>(() => createExampleDoc());

  const resetView = useCallback((tab: BottomTab) => {
    setCompareOpen(false);
    setSurface('map');
    setBottomTab(tab);
    setSaveDialogOpen(false);
  }, [setBottomTab, setCompareOpen, setSaveDialogOpen, setSurface]);

  const handleLoadSample = useCallback(() => {
    replaceDoc({ ...createExampleDoc(), amountUnit: doc.amountUnit });
    resetView('draw');
    trackEvent('winter_sample_loaded', 'winter');
    notify('Loaded the sample storm', 'success');
  }, [doc.amountUnit, notify, replaceDoc, resetView]);

  const handleNewBlank = useCallback(() => {
    replaceDoc({ ...createBlankDoc(), amountUnit: doc.amountUnit });
    resetView('windows');
    notify('Blank forecast started. Create a window, then add a layer.', 'info');
  }, [doc.amountUnit, notify, replaceDoc, resetView]);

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
  }, [cloudSnapshot, notify, replaceDoc, setCompareOpen]);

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
  }, [notify, replaceDoc, setCompareOpen]);

  return {
    cloudState, setCloudState, handleLoadSample, handleNewBlank, handleSaveToCloud,
    handleOpenCloudCopy, handleDeleteCloudCopy, handleExportJson, handleImportJsonText,
  };
}

export function useWinterBottomActions(args: Args) {
  return {
    ...useAreaActions(args),
    ...useContentActions(args),
    ...useDocActions(args),
  };
}
