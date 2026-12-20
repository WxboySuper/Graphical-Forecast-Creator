import type { WinterLayout } from '../../pages/WinterPage';

export const WINTER_LAYOUT_PREFERENCE_KEY = 'gfc-winter-layout';

export const readWinterLayoutPreference = (): WinterLayout | null => {
  try {
    const value = localStorage.getItem(WINTER_LAYOUT_PREFERENCE_KEY);
    return value === 'bottom' || value === 'sidebar' ? value : null;
  } catch {
    return null;
  }
};

export const writeWinterLayoutPreference = (layout: WinterLayout): void => {
  try {
    localStorage.setItem(WINTER_LAYOUT_PREFERENCE_KEY, layout);
  } catch {
    // The URL remains the active choice when browser storage is unavailable.
  }
};

