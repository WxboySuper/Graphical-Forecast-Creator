import type { MultiPolygon, Polygon } from 'geojson';
import { geometryHasOnlyValidRings } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';
import type { OutlookGeometry } from './landmaskSliverAutosaveTypes';

const isRingShape = (value: unknown): value is Polygon['coordinates'][number] =>
  Array.isArray(value)
  && value.length > 0
  && value.every((point) =>
    Array.isArray(point)
    && point.length >= 2
    && Number.isFinite(point[0])
    && Number.isFinite(point[1]),
  );

const isValidPolygonCoordinates = (coordinates: unknown): coordinates is Polygon['coordinates'] => {
  if (!Array.isArray(coordinates) || coordinates.length === 0 || !coordinates.every(isRingShape)) return false;
  return geometryHasOnlyValidRings({ type: 'Polygon', coordinates });
};

const isValidMultiPolygonCoordinates = (coordinates: unknown): coordinates is MultiPolygon['coordinates'] =>
  Array.isArray(coordinates)
  && coordinates.length > 0
  && coordinates.every(isValidPolygonCoordinates);

export const isValidPersistedOutlookGeometry = (value: unknown): value is OutlookGeometry => {
  if (!value || typeof value !== 'object') return false;
  const geometry = value as OutlookGeometry;
  if (geometry.type === 'Polygon') return isValidPolygonCoordinates(geometry.coordinates);
  return geometry.type === 'MultiPolygon' && isValidMultiPolygonCoordinates(geometry.coordinates);
};
