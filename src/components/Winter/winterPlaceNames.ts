import type { WinterLayout } from '../../pages/WinterPage';

/**
 * Where a window or layer lives in each layout. The bottom layout has Windows
 * and Layers tabs; the sidebar keeps both as sections of its Forecast tab.
 */
export const windowsPlace = (layout: WinterLayout): string =>
  (layout === 'sidebar' ? "the Forecast tab's Time windows section" : 'the Windows tab');

export const layersPlace = (layout: WinterLayout): string =>
  (layout === 'sidebar' ? "the Forecast tab's Layers section" : 'the Layers tab');
