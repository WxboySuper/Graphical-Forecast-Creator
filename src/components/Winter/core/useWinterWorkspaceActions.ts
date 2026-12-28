/**
 * Action handlers shared by every Winter layout (sidebar and bottom). State lives in core;
 * these only wire user intents to it. Each layout supplies its own panel navigation and
 * toast wording through `WinterWorkspaceLayout`, so the layouts keep their own behavior.
 */
import { useCallback } from 'react';
import type OLMap from 'ol/Map';
import type { Polygon } from 'geojson';
import { centerBoxPolygon } from './mapBox';
import { trackEvent } from '../../../lib/telemetry/events';
import { downloadJsonExport } from './winterExport';
import { createBlankDoc, createExampleDoc, getActiveLayer, newId, sanitizeWinterDoc } from './winterModel';
import type { useWinterForecast } from './useWinterForecast';
import type { WinterArea, WinterNotify, WinterTimelineEntry, WinterWindow } from './winterTypes';
import type { NewWindowInput } from '../sidebar/panels/WindowsPanel';
import type { NewTimelineInput } from '../sidebar/panels/TimelinePanel';
import { toastName } from './winterToastText';
import {
  areasInWindow,
  removeTimelineFromDoc,
  removeWindowFromDoc,
  updateTimelineInDoc,
  updateWindowInDoc,
  type TimelineEditInput,
  type WindowEditInput,
} from './winterWindowEdits';

/** The window or layer a draw action still needs. */
export type WinterSetupGap = 'window' | 'layer';
/** The panel a sample or blank forecast opens onto. */
export type WinterStartView = 'draw' | 'windows';

/** Per-layout hooks: panel navigation, toast wording, and dialog state owned by the layout. */
export interface WinterWorkspaceLayout {
  setCompareOpen: (open: boolean) => void;
  setSaveDialogOpen: (open: boolean) => void;
  /** Toast shown when a draw action is blocked by a missing window or layer. */
  setupMessage: (gap: WinterSetupGap) => string;
  /** Opens the layout panel that fixes a blocked draw action. */
  revealSetup: (gap: WinterSetupGap) => void;
  /** Toast shown after a box area is added at the center of the view. */
  boxAddedMessage: (hasCategory: boolean) => string;
  /** Opens the layout's start view after a sample or blank forecast replaces the document. */
  landAfterReplace: (view: WinterStartView) => void;
}

export interface WinterWorkspaceActionsArgs extends WinterWorkspaceLayout {
  /** Detaches the open cloud copy when a new, sample, or imported forecast replaces the document. */
  forgetCloudCopy: () => void;
  controller: ReturnType<typeof useWinterForecast>;
  notify: WinterNotify;
  map: OLMap | null;
}

const showLayer = (controller: WinterWorkspaceActionsArgs['controller'], layerId: string): void => {
  controller.updateDoc((previous) => ({
    ...previous,
    layers: previous.layers.map((item) => (item.id === layerId ? { ...item, visible: true } : item)),
  }));
};

/** Shared area insertion keeps both map tools on core history. */
function useAddAreaAction(controller: WinterWorkspaceActionsArgs['controller']) {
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

function useDrawPolygonAction(controller: WinterWorkspaceActionsArgs['controller'], notify: WinterNotify) {
  const { doc, setTool } = controller;
  const addArea = useAddAreaAction(controller);
  return useCallback((polygon: Polygon) => {
    if (!addArea(polygon, 'draw')) notify('Create a time window and layer first.', 'warning');
    else {
      const layer = getActiveLayer(doc);
      const category = layer?.categories.find((item) => item.id === (layer.activeCategoryId ?? layer.categories[0]?.id));
      notify(layer && category ? `Area added to ${toastName(layer.name)} as ${toastName(category.label)}` : `Area added to ${layer ? toastName(layer.name) : 'the layer'}`, 'success');
    }
    setTool('select');
  }, [addArea, doc, notify, setTool]);
}

function useDrawToolAction(args: Pick<WinterWorkspaceActionsArgs, 'controller' | 'notify' | 'setupMessage' | 'revealSetup'>) {
  const { controller, notify, setupMessage, revealSetup } = args;
  const { doc, setTool } = controller;
  const activeLayer = getActiveLayer(doc);
  return useCallback(() => {
    const gap: WinterSetupGap | null = !doc.activeWindowId ? 'window' : !activeLayer ? 'layer' : null;
    if (gap) {
      notify(setupMessage(gap), 'warning');
      revealSetup(gap);
      return;
    }
    if (activeLayer && !activeLayer.visible) showLayer(controller, activeLayer.id);
    setTool('draw');
  }, [activeLayer, controller, doc.activeWindowId, notify, revealSetup, setupMessage, setTool]);
}

function useBoxAction(args: Pick<WinterWorkspaceActionsArgs, 'controller' | 'notify' | 'map' | 'boxAddedMessage'>) {
  const { controller, notify, map, boxAddedMessage } = args;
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
    notify(boxAddedMessage(Boolean(layer.activeCategoryId ?? layer.categories[0]?.id)), 'success');
  }, [addArea, boxAddedMessage, controller, doc, map, notify]);
}

function useAreaManagementActions(controller: WinterWorkspaceActionsArgs['controller'], notify: WinterNotify) {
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

function useAreaActions(args: WinterWorkspaceActionsArgs) {
  return {
    handleAreaDrawn: useDrawPolygonAction(args.controller, args.notify),
    handleDrawTool: useDrawToolAction(args),
    handleAddBox: useBoxAction(args),
    ...useAreaManagementActions(args.controller, args.notify),
  };
}

/** Windows, timeline entries and discussion text. */
function useContentActions({ controller, notify, setCompareOpen }: Pick<WinterWorkspaceActionsArgs, 'controller' | 'notify' | 'setCompareOpen'>) {
  const { doc, updateDoc, selectArea, setTool, setActiveWindowId } = controller;

  const handleSelectWindow = useCallback((id: string) => {
    setCompareOpen(false);
    setActiveWindowId(id);
    selectArea(null);
  }, [selectArea, setActiveWindowId, setCompareOpen]);

  const handleAddWindow = useCallback((input: NewWindowInput) => {
    const nextWindow: WinterWindow = { id: newId('w'), name: input.name, type: input.type, starts: input.starts, ends: input.ends };
    updateDoc((previous) => ({ ...previous, windows: [...previous.windows, nextWindow], activeWindowId: nextWindow.id }));
    setCompareOpen(false);
    selectArea(null);
    setTool('select');
    trackEvent('winter_window_created', nextWindow.type);
    notify(`Created window "${toastName(nextWindow.name)}"`, 'success');
  }, [notify, selectArea, setCompareOpen, setTool, updateDoc]);

  const handleAddTimelineEntry = useCallback((input: NewTimelineInput) => {
    const entry: WinterTimelineEntry = { id: newId('t'), time: input.time, title: input.title, note: input.note, windowId: input.windowId };
    updateDoc((previous) => ({ ...previous, timeline: [...previous.timeline, entry] }));
    notify('Timeline entry added', 'success');
  }, [notify, updateDoc]);

  const handleUpdateWindow = useCallback((input: WindowEditInput) => {
    updateDoc((previous) => updateWindowInDoc(previous, input));
    trackEvent('winter_window_updated', input.type);
    notify(`Updated window "${toastName(input.name)}"`, 'success');
  }, [notify, updateDoc]);

  const handleRemoveWindow = useCallback((id: string) => {
    const target = doc.windows.find((window) => window.id === id);
    if (!target) return;
    const areaCount = areasInWindow(doc, id).length;
    updateDoc((previous) => removeWindowFromDoc(previous, id));
    selectArea(null);
    trackEvent('winter_window_deleted', target.type);
    const areaText = areaCount > 0 ? ` and ${areaCount} area${areaCount === 1 ? '' : 's'}` : '';
    notify(`Deleted window "${toastName(target.name)}"${areaText}. Undo is available.`, 'info');
  }, [doc, notify, selectArea, updateDoc]);

  const handleUpdateTimelineEntry = useCallback((input: TimelineEditInput) => {
    updateDoc((previous) => updateTimelineInDoc(previous, input));
    trackEvent('winter_timeline_updated', input.windowId ? 'linked' : 'unlinked');
    notify('Timeline entry updated', 'success');
  }, [notify, updateDoc]);

  const handleRemoveTimelineEntry = useCallback((id: string) => {
    const linked = doc.timeline.some((entry) => entry.id === id && entry.windowId !== null);
    updateDoc((previous) => removeTimelineFromDoc(previous, id));
    trackEvent('winter_timeline_deleted', linked ? 'linked' : 'unlinked');
    notify('Timeline entry removed. Undo is available.', 'info');
  }, [doc.timeline, notify, updateDoc]);

  const handleDiscussionChange = useCallback((html: string) => {
    updateDoc((previous) => (previous.discussion === html ? previous : { ...previous, discussion: html }));
  }, [updateDoc]);

  return {
    handleSelectWindow,
    handleAddWindow,
    handleUpdateWindow,
    handleRemoveWindow,
    handleAddTimelineEntry,
    handleUpdateTimelineEntry,
    handleRemoveTimelineEntry,
    handleDiscussionChange,
  };
}

/** Sample/blank docs and JSON import/export. Cloud save and open live in useWinterCloud. */
function useDocActions({ controller, notify, setCompareOpen, setSaveDialogOpen, landAfterReplace, forgetCloudCopy }: Pick<WinterWorkspaceActionsArgs, 'controller' | 'notify' | 'setCompareOpen' | 'setSaveDialogOpen' | 'landAfterReplace' | 'forgetCloudCopy'>) {
  const { doc, replaceDoc } = controller;

  const handleLoadSample = useCallback(() => {
    replaceDoc(createExampleDoc());
    forgetCloudCopy();
    setCompareOpen(false);
    landAfterReplace('draw');
    setSaveDialogOpen(false);
    trackEvent('winter_sample_loaded', 'winter');
    notify('Loaded the sample storm', 'success');
  }, [forgetCloudCopy, landAfterReplace, notify, replaceDoc, setCompareOpen, setSaveDialogOpen]);

  const handleNewBlank = useCallback(() => {
    replaceDoc({ ...createBlankDoc(), amountUnit: doc.amountUnit });
    forgetCloudCopy();
    setCompareOpen(false);
    landAfterReplace('windows');
    setSaveDialogOpen(false);
    notify('Blank forecast started. Create a window, then add a layer.', 'info');
  }, [doc.amountUnit, forgetCloudCopy, landAfterReplace, notify, replaceDoc, setCompareOpen, setSaveDialogOpen]);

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
      forgetCloudCopy();
      setCompareOpen(false);
      notify('Imported forecast JSON', 'success');
    } catch {
      notify('Could not import that file. Choose a Winter forecast JSON export.', 'error');
    }
  }, [forgetCloudCopy, notify, replaceDoc, setCompareOpen]);

  return { handleLoadSample, handleNewBlank, handleExportJson, handleImportJsonText };
}

export function useWinterWorkspaceActions(args: WinterWorkspaceActionsArgs) {
  return {
    ...useAreaActions(args),
    ...useContentActions(args),
    ...useDocActions(args),
  };
}
