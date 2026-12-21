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
    windowId: area.windowId,
    layerId: area.layerId,
    categoryId: area.categoryId,
    threshold: area.threshold,
    geometry: area.geometry,
  }));

const areaChanged = (previous: StoredArea | undefined, area: WinterArea): boolean => {
  if (!previous) return true;
  if (previous.layerId !== area.layerId) return true;
  if (previous.windowId !== area.windowId) return true;
  if (previous.categoryId !== area.categoryId) return true;
  if ((previous.threshold ?? null) !== (area.threshold ?? null)) return true;
  return !isEqual(previous.geometry, area.geometry);
};

const toStoredArea = (area: WinterArea, previous: StoredArea | undefined, now: string): StoredArea => ({
  id: area.id,
  layerId: area.layerId,
  windowId: area.windowId,
  categoryId: area.categoryId,
  threshold: area.threshold === undefined ? (previous?.threshold ?? null) : area.threshold,
  geometry: area.geometry,
  createdAt: previous?.createdAt ?? now,
  updatedAt: areaChanged(previous, area) ? now : (previous?.updatedAt ?? now),
});

const replacePreviousAreas = (previous: StoredArea[], mappedById: Map<string, StoredArea>): StoredArea[] =>
  previous.flatMap((area) => {
    if (!isPolygonArea(area)) return [area];
    const replacement = mappedById.get(area.id);
    return replacement ? [replacement] : [];
  });

const addedAreas = (mapped: StoredArea[], previousIds: Set<string>): StoredArea[] =>
  mapped.filter((area) => !previousIds.has(area.id));

/** Maps legacy editor areas to stored areas, preserving stored-only fields and MultiPolygons. */
export const legacyAreasToStored = (
  areas: WinterArea[],
  previous: StoredArea[],
  now = new Date().toISOString(),
): StoredArea[] => {
  const previousById = new Map(previous.map((area) => [area.id, area]));
  const mapped = areas.map((area) => toStoredArea(area, previousById.get(area.id), now));
  const mappedById = new Map(mapped.map((area) => [area.id, area]));
  const ordered = replacePreviousAreas(previous, mappedById);
  return [...ordered, ...addedAreas(mapped, new Set(previousById.keys()))];
};
