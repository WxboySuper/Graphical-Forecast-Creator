/**
 * Winter data model tests: edits, cascading deletes, units, and the saved-forecast
 * reader. These are pure functions, so no DOM or map is needed.
 */
import {
  amountFromInput,
  amountToDisplay,
  applyWinterAction,
  emptyWinterForecast,
  formatCategoryRange,
  normalizeWinterForecast,
  sampleWinterForecast,
  visibleShapesForWindow,
  type WinterLayer,
} from './winterModel';

const categorical: WinterLayer = {
  id: 'l1',
  name: 'Snow',
  kind: 'snow',
  type: 'categorical',
  visible: true,
  categories: [{ id: 'c1', label: '1 to 3 in', color: '#60a5fa', min: 1, max: 3 }],
};

describe('winter model edits', () => {
  it('removing a window removes its shapes and unlinks its timeline entries', () => {
    const forecast = sampleWinterForecast();
    const next = applyWinterAction(forecast, { type: 'removeWindow', id: 'w-night' });

    expect(next.windows.map((w) => w.id)).not.toContain('w-night');
    expect(next.shapes.some((s) => s.windowId === 'w-night')).toBe(false);
    expect(next.timeline.find((t) => t.id === 't-1')?.windowId).toBeNull();
  });

  it('removing a category removes the shapes drawn with it', () => {
    const forecast = sampleWinterForecast();
    const next = applyWinterAction(forecast, { type: 'removeCategory', layerId: 'l-snow', categoryId: 'c-mid' });

    expect(next.layers[0].categories.map((c) => c.id)).not.toContain('c-mid');
    expect(next.shapes.some((s) => s.categoryId === 'c-mid')).toBe(false);
  });

  it('returns the same object for a no-op edit so history skips it', () => {
    const forecast = sampleWinterForecast();
    expect(applyWinterAction(forecast, { type: 'setUnits', units: 'in' })).toBe(forecast);
    expect(applyWinterAction(forecast, { type: 'moveLayer', id: 'l-snow', direction: -1 })).toBe(forecast);
  });

  it('moves a layer within its bounds', () => {
    const forecast = sampleWinterForecast();
    const moved = applyWinterAction(forecast, { type: 'moveLayer', id: 'l-ice', direction: -1 });
    expect(moved.layers.map((l) => l.id)).toEqual(['l-ice', 'l-snow', 'l-sleet']);
  });

  it('shows only visible layers of the chosen window', () => {
    const forecast = applyWinterAction(sampleWinterForecast(), { type: 'updateLayer', id: 'l-ice', patch: { visible: false } });
    const ids = visibleShapesForWindow(forecast, 'w-night').map((s) => s.id);
    expect(ids).not.toContain('s-4');
    expect(ids).toContain('s-1');
    expect(visibleShapesForWindow(forecast, null)).toEqual([]);
  });
});

describe('winter units', () => {
  it('stores inches and shows centimetres when the setting is cm', () => {
    expect(amountToDisplay(1, categorical, 'in')).toBe(1);
    expect(amountToDisplay(1, categorical, 'cm')).toBe(2.54);
  });

  it('converts typed centimetres back to inches and treats empty as no limit', () => {
    expect(amountFromInput('2.54', categorical, 'cm')).toBe(1);
    expect(amountFromInput('', categorical, 'cm')).toBeNull();
    expect(amountFromInput('abc', categorical, 'in')).toBeUndefined();
  });

  it('keeps probabilistic values as percent regardless of the amount units', () => {
    const probabilistic: WinterLayer = { ...categorical, type: 'probabilistic' };
    expect(amountFromInput('40', probabilistic, 'cm')).toBe(40);
    expect(formatCategoryRange({ id: 'x', label: 'x', color: '#000', min: 30, max: null }, probabilistic, 'in')).toBe('30% and up');
  });

  it('formats open and closed category ranges', () => {
    expect(formatCategoryRange({ id: 'a', label: 'a', color: '#000', min: 1, max: 3 }, categorical, 'in')).toBe('1–3 in');
    expect(formatCategoryRange({ id: 'b', label: 'b', color: '#000', min: 6, max: null }, categorical, 'in')).toBe('6 in and up');
    expect(formatCategoryRange({ id: 'c', label: 'c', color: '#000', min: null, max: 1 }, categorical, 'in')).toBe('under 1 in');
  });
});

describe('winter saved forecast', () => {
  it('reads an empty forecast as the first visit', () => {
    expect(normalizeWinterForecast(null)).toBeNull();
    expect(normalizeWinterForecast({ windows: 'nope' })).toBeNull();
    expect(normalizeWinterForecast({ windows: [], layers: [] })).toEqual({ ...emptyWinterForecast(), units: 'in' });
  });

  it('falls back to inches for an unknown unit value', () => {
    expect(normalizeWinterForecast({ windows: [], layers: [], units: 'mm' })?.units).toBe('in');
  });
});
