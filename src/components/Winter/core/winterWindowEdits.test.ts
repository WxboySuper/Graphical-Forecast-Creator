import type { WinterForecastDoc } from './winterTypes';
import {
  areasInWindow,
  removeTimelineFromDoc,
  removeWindowFromDoc,
  timelineLinksToWindow,
  updateTimelineInDoc,
  updateWindowInDoc,
} from './winterWindowEdits';

const baseDoc = (): WinterForecastDoc => ({
  version: 1,
  title: 'Test',
  amountUnit: 'inches',
  activeWindowId: 'w1',
  activeLayerId: 'l1',
  windows: [
    { id: 'w1', name: 'Friday', type: 'period', starts: 'Fri 7:00 AM', ends: 'Fri 9:00 PM' },
    { id: 'w2', name: 'Sat band', type: 'event', starts: 'Sat 4:00 PM', ends: '' },
  ],
  layers: [],
  areas: [
    { id: 'a1', windowId: 'w1', layerId: 'l1', categoryId: null, geometry: { type: 'Polygon', coordinates: [] } },
    { id: 'a2', windowId: 'w2', layerId: 'l1', categoryId: null, geometry: { type: 'Polygon', coordinates: [] } },
    { id: 'a3', windowId: 'w1', layerId: 'l2', categoryId: null, geometry: { type: 'Polygon', coordinates: [] } },
  ],
  timeline: [
    { id: 't1', time: 'Fri 8:00 PM', title: 'Band forms', note: '', windowId: 'w1' },
    { id: 't2', time: 'Sun 6:00 AM', title: 'Clears out', note: 'Watch ice', windowId: null },
  ],
  discussion: '',
} as WinterForecastDoc);

describe('winterWindowEdits', () => {
  it('lists the areas and timeline links that a window owns', () => {
    const doc = baseDoc();
    expect(areasInWindow(doc, 'w1').map((area) => area.id)).toEqual(['a1', 'a3']);
    expect(timelineLinksToWindow(doc, 'w1').map((entry) => entry.id)).toEqual(['t1']);
    expect(timelineLinksToWindow(doc, 'w2')).toEqual([]);
  });

  it('updates a window in place and keeps the rest of the document', () => {
    const next = updateWindowInDoc(baseDoc(), { id: 'w2', name: 'Sat night', type: 'period', starts: 'Sat 4:00 PM', ends: 'Sun 2:00 AM' });
    expect(next.windows[1]).toEqual({ id: 'w2', name: 'Sat night', type: 'period', starts: 'Sat 4:00 PM', ends: 'Sun 2:00 AM' });
    expect(next.windows[0]).toEqual(baseDoc().windows[0]);
    expect(next.areas).toEqual(baseDoc().areas);
  });

  it('returns the same document when the window to update is unknown', () => {
    const doc = baseDoc();
    expect(updateWindowInDoc(doc, { id: 'missing', name: 'x', type: 'event', starts: 'x', ends: '' })).toBe(doc);
  });

  it('deletes a window with its areas and unlinks its timeline entries', () => {
    const next = removeWindowFromDoc(baseDoc(), 'w1');
    expect(next.windows.map((window) => window.id)).toEqual(['w2']);
    expect(next.areas.map((area) => area.id)).toEqual(['a2']);
    expect(next.timeline.find((entry) => entry.id === 't1')?.windowId).toBeNull();
    expect(next.timeline.find((entry) => entry.id === 't2')?.windowId).toBeNull();
    expect(next.timeline.map((entry) => entry.id)).toEqual(['t1', 't2']);
  });

  it('moves the active window to the first remaining window when the active one is deleted', () => {
    expect(removeWindowFromDoc(baseDoc(), 'w1').activeWindowId).toBe('w2');
  });

  it('keeps the active window when another window is deleted', () => {
    expect(removeWindowFromDoc(baseDoc(), 'w2').activeWindowId).toBe('w1');
  });

  it('clears the active window when the last window is deleted', () => {
    const doc = { ...baseDoc(), windows: [baseDoc().windows[0]], activeWindowId: 'w1' };
    expect(removeWindowFromDoc(doc, 'w1').activeWindowId).toBeNull();
  });

  it('updates and removes a timeline entry, and ignores unknown ids', () => {
    const doc = baseDoc();
    const edited = updateTimelineInDoc(doc, { id: 't2', time: 'Sun 7:00 AM', title: 'Clear', note: '', windowId: 'w2' });
    expect(edited.timeline[1]).toEqual({ id: 't2', time: 'Sun 7:00 AM', title: 'Clear', note: '', windowId: 'w2' });
    expect(updateTimelineInDoc(doc, { id: 'missing', time: '', title: '', note: '', windowId: null })).toBe(doc);
    expect(removeTimelineFromDoc(doc, 't1').timeline.map((entry) => entry.id)).toEqual(['t2']);
    expect(removeTimelineFromDoc(doc, 'missing')).toBe(doc);
  });
});
