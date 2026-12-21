/** Maps area shapes between the legacy editor and the stored Winter forecast. */
import type { Polygon } from 'geojson';
import type { WinterArea as StoredArea } from '../../../types/winter';
import type { WinterArea } from './winterTypes';
import { isEqual } from './winterValueEquality';

const isPolygonArea = (area: StoredArea): area is StoredArea & { geometry: Polygon } =>
  area.geometry.type === 'Polygon';

/** Projects stored polygon areas into the legacy editor shape. MultiPolygons stay in Redux only. */
export const storedAreasToLegacy = (areas: StoredArea[]): WinterArea[] =>
  areas.filter(isPolygonArea).map((area) => ({
    id: area.id,
    windowId: area.windowId ?? '',
    layerId: area.layerId,
    categoryId: area.categoryId,
    geometry: area.geometry,
  }));

const legacyWindowId = (windowId: string): string | null => (windowId === '' ? null : windowId);

const areaChanged = (previous: StoredArea | undefined, area: WinterArea, windowId: string | null): boolean => {
  if (!previous) return true;
  if (previous.layerId !== area.layerId) return true;
  if (previous.windowId !== windowId) return true;
  if (previous.categoryId !== area.categoryId) return true;
  return !isEqual(previous.geometry, area.geometry);
};

const toStoredArea = (area: WinterArea, previous: StoredArea | undefined, now: string): StoredArea => {
  const windowId = legacyWindowId(area.windowId);
  return {
    id: area.id,
    layerId: area.layerId,
    windowId,
    categoryId: area.categoryId,
    threshold: previous?.threshold ?? null,
    geometry: area.geometry,
    createdAt: previous?.createdAt ?? now,
    updatedAt: areaChanged(previous, area, windowId) ? now : (previous?.updatedAt ?? now),
  };
};

/** Maps legacy editor areas to stored areas, preserving stored-only fields and MultiPolygons. */
export const legacyAreasToStored = (
  areas: WinterArea[],
  previous: StoredArea[],
  now = new Date().toISOString(),
): StoredArea[] => {
  const previousById = new Map(previous.map((area) => [area.id, area]));
  const mapped = areas.map((area) => toStoredArea(area, previousById.get(area.id), now));
  const preserved = previous.filter((area) => !isPolygonArea(area));
  return [...mapped, ...preserved];
};
