import { projectWinterDocParts } from './winterReduxModel';
import type { WinterForecast } from '../../../types/winter';

const editor = { activeWindowId: null, activeLayerId: null, windows: [], timeline: [] };
const parts = (windows: WinterForecast['windows']) => ({
  title: 'Test',
  discussion: '',
  layers: [],
  areas: [],
  amountUnit: 'inches' as const,
  windows,
  timeline: [],
});

describe('projectWinterDocParts active window', () => {
  it('selects the first live window when the editor has none, such as after an undo restores the last window', () => {
    const windows = [{ id: 'w1', name: 'Only window', kind: 'period' as const, startsAt: '2026-12-17T19:00:00Z', endsAt: '2026-12-18T07:00:00Z' }];
    expect(projectWinterDocParts(editor, parts(windows)).activeWindowId).toBe('w1');
  });

  it('keeps no selection when there are no windows', () => {
    expect(projectWinterDocParts(editor, parts([])).activeWindowId).toBeNull();
  });
});
