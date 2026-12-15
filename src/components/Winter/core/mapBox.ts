/**
 * Map box helper kept free of OpenLayers runtime imports so the Winter route
 * can stay inside its lazy-route budget and load the map chunk separately.
 */
import type OLMap from 'ol/Map';
import type { Polygon } from 'geojson';
import { WINTER_DOMAIN, isValidPolygon } from './winterModel';

const MERCATOR_RADIUS = 6378137;

/** Converts an EPSG:3857 x coordinate to longitude without importing OpenLayers projections. */
const mercatorXToLon = (x: number): number => (x / MERCATOR_RADIUS) * (180 / Math.PI);

/** Converts an EPSG:3857 y coordinate to latitude. */
const mercatorYToLat = (y: number): number =>
  (2 * Math.atan(Math.exp(y / MERCATOR_RADIUS)) - Math.PI / 2) * (180 / Math.PI);

/** A rectangle covering the middle half of the current map view, clamped to the Winter domain. */
// skipcq: JS-D1001
export const centerBoxPolygon = (map: OLMap): Polygon | null => {
  const size = map.getSize();
  if (!size) return null;
  const [viewWest, viewSouth, viewEast, viewNorth] = map.getView().calculateExtent(size);
  const rawWest = mercatorXToLon(viewWest);
  const rawEast = mercatorXToLon(viewEast);
  const rawSouth = mercatorYToLat(viewSouth);
  const rawNorth = mercatorYToLat(viewNorth);
  const west = Math.max(WINTER_DOMAIN.west, Math.min(WINTER_DOMAIN.east, rawWest));
  const east = Math.max(WINTER_DOMAIN.west, Math.min(WINTER_DOMAIN.east, rawEast));
  const south = Math.max(WINTER_DOMAIN.south, Math.min(WINTER_DOMAIN.north, rawSouth));
  const north = Math.max(WINTER_DOMAIN.south, Math.min(WINTER_DOMAIN.north, rawNorth));
  if (east <= west || north <= south) return null;
  const dx = (east - west) / 4;
  const dy = (north - south) / 4;
  const [w, s, e, n] = [west + dx, south + dy, east - dx, north - dy];
  if (e <= w || n <= s) return null;
  const ring: [number, number][] = [[w, s], [e, s], [e, n], [w, n], [w, s]];
  const polygon: Polygon = { type: 'Polygon', coordinates: [ring] };
  return isValidPolygon(polygon) ? polygon : null;
};
