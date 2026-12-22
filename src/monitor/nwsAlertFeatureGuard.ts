/**
 * Guard for NWS alert entries before they reach the filter or the map. It keeps
 * the Monitor page from unmounting on a malformed feature.
 */

/** GeoJSON geometry types the alert map can read. Anything else (for example Circle) is skipped. */
const SUPPORTED_ALERT_GEOMETRY_TYPES = new Set([
  'Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon', 'GeometryCollection',
]);

/**
 * Returns whether one NWS feature can be read safely. A null entry or an
 * unsupported geometry type would throw in the filter or the map sync and
 * blank the page, so those entries are dropped. A null geometry is kept: it
 * is valid GeoJSON and is skipped later.
 */
export const isReadableNwsAlertFeature = (feature: unknown): boolean => {
  if (!feature || typeof feature !== 'object') return false;
  const geometry = (feature as { geometry?: { type?: unknown } | null }).geometry;
  if (geometry === null || geometry === undefined) return true;
  return typeof geometry.type === 'string' && SUPPORTED_ALERT_GEOMETRY_TYPES.has(geometry.type);
};
