/**
 * Edit and delete actions for time windows and timeline entries, shared by both Winter layouts.
 * Creation stays in useWinterWorkspaceActions; these only wire edits to the document and the toasts.
 */
import { useCallback } from 'react';
import { trackEvent } from '../../../lib/telemetry/events';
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
import type { useWinterForecast } from './useWinterForecast';
import type { WinterNotify } from './winterTypes';

export function useWinterEntryActions({ controller, notify }: { controller: ReturnType<typeof useWinterForecast>; notify: WinterNotify }) {
  const { doc, updateDoc, selectArea } = controller;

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

  return { handleUpdateWindow, handleRemoveWindow, handleUpdateTimelineEntry, handleRemoveTimelineEntry };
}
