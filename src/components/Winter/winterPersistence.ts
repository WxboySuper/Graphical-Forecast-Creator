/**
 * Local persistence, JSON import/export, and display unit helpers for Winter.
 */
import type { WinterForecastState, WinterLayer, WinterUnits, WinterWindow } from './winterTypes';

export const WINTER_STORAGE_KEY = 'gfc_winter_workspace_v1';

export const getWinterUnitSuffix = (layer: Pick<WinterLayer, 'type' | 'mode'> | null | undefined, units: WinterUnits): string => {
  if (!layer) return units === 'us' ? 'in' : 'cm';
  if (layer.mode === 'probabilistic') return '%';
  if (units === 'us') return 'in';
  return layer.type === 'ice' ? 'mm' : 'cm';
};

export const getActiveWindow = (state: WinterForecastState): WinterWindow | null =>
  state.windows.find((win) => win.id === state.activeWindowId) ?? state.windows[0] ?? null;

export const getActiveLayer = (win: WinterWindow | null): WinterLayer | null =>
  win ? (win.layers.find((layer) => layer.id === win.activeLayerId) ?? win.layers[0] ?? null) : null;

export const loadWinterState = (): WinterForecastState | null => {
  try {
    const raw = localStorage.getItem(WINTER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (isValidWinterState(parsed)) return parsed;
    return null;
  } catch {
    return null;
  }
};

export const saveWinterState = (state: WinterForecastState): void => {
  try {
    localStorage.setItem(WINTER_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota or private-browsing storage failures
  }
};

export const isValidWinterState = (value: unknown): value is WinterForecastState => {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<WinterForecastState>;
  return (
    (candidate.units === 'us' || candidate.units === 'metric')
    && Array.isArray(candidate.windows)
    && Array.isArray(candidate.timeline)
    && typeof candidate.discussion === 'string'
  );
};

export const downloadWinterJson = (state: WinterForecastState): void => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'gfc-winter-forecast.json';
  link.click();
  URL.revokeObjectURL(url);
};
