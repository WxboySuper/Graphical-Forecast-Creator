/**
 * Cloud-cycle payload validation for the discriminated cloud payload union.
 *
 * Legacy Severe and Custom payloads are untagged or carry a workspace envelope
 * and pass through unchanged. A Winter payload must be a full Winter envelope
 * whose shape matches the client contract in src/utils/winterValidation.ts and
 * src/utils/winterPersistence.ts. Keep the two in step. Winter saves are only
 * accepted while the `winterWorkspace` flag is on for this deployment target.
 */
'use strict';

const WORKSPACE_IDS = ['severe', 'mesoscale', 'custom', 'tropical', 'winter'];
const WINTER_SCHEMA_VERSION = 1;
const MAX_ID_LENGTH = 128;
const MAX_WINTER_NAME_LENGTH = 200;
const MAX_WINTER_LABEL_LENGTH = 120;
const MAX_WINTER_TITLE_LENGTH = 120;
const MAX_WINTER_DISCUSSION_LENGTH = 50000;
const MAX_WINTER_TIMELINE_DETAIL_LENGTH = 1000;
const MAX_WINTER_AREA_VERTICES = 5000;

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const ENVELOPE_KEYS = ['schemaVersion', 'workspaceId', 'forecast'];
const FORECAST_KEYS = ['title', 'windows', 'layers', 'areas', 'timeline', 'discussion', 'amountUnit'];
const WINDOW_KEYS = ['id', 'name', 'kind', 'startsAt', 'endsAt'];
const CATEGORY_KEYS = ['id', 'label', 'color', 'minAmount', 'maxAmount'];
const LAYER_KEYS = ['id', 'windowId', 'name', 'precipitationType', 'displayMode', 'categories', 'thresholds', 'visible'];
const AREA_KEYS = ['id', 'layerId', 'windowId', 'categoryId', 'threshold', 'geometry', 'createdAt', 'updatedAt'];
const TIMELINE_KEYS = ['id', 'windowId', 'at', 'title', 'detail'];
const GEOMETRY_KEYS = ['type', 'coordinates'];

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasOnlyKeys = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
const isEnum = (value, allowed) => allowed.includes(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isId = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_ID_LENGTH;
const isNullableId = (value) => value === null || isId(value);
const isBoundedText = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const isAmount = (value) => value === null || isFiniteNumber(value);
const isIsoTime = (value) => typeof value === 'string' && ISO_TIME.test(value) && Number.isFinite(Date.parse(value));
const hasUniqueIds = (entries) => new Set(entries.map((entry) => entry.id)).size === entries.length;
const isCollection = (value, check) => Array.isArray(value) && value.every(check) && hasUniqueIds(value);

const isWinterWindow = (value) => isRecord(value)
  && hasOnlyKeys(value, WINDOW_KEYS)
  && isId(value.id)
  && isBoundedText(value.name, MAX_WINTER_NAME_LENGTH)
  && isEnum(value.kind, ['period', 'event'])
  && isIsoTime(value.startsAt)
  && isIsoTime(value.endsAt)
  && Date.parse(value.startsAt) <= Date.parse(value.endsAt);

const isWinterCategory = (value) => isRecord(value)
  && hasOnlyKeys(value, CATEGORY_KEYS)
  && isId(value.id)
  && isBoundedText(value.label, MAX_WINTER_LABEL_LENGTH)
  && typeof value.color === 'string' && HEX_COLOR.test(value.color)
  && isAmount(value.minAmount)
  && isAmount(value.maxAmount);

const isWinterLayer = (value) => isRecord(value)
  && hasOnlyKeys(value, LAYER_KEYS)
  && isId(value.id)
  && isNullableId(value.windowId)
  && isBoundedText(value.name, MAX_WINTER_NAME_LENGTH)
  && isEnum(value.precipitationType, ['snow', 'ice'])
  && isEnum(value.displayMode, ['probabilistic', 'categorical'])
  && typeof value.visible === 'boolean'
  && isCollection(value.categories, isWinterCategory)
  && Array.isArray(value.thresholds)
  && value.thresholds.every(isFiniteNumber);

const isPosition = (position) => Array.isArray(position)
  && position.length === 2
  && isFiniteNumber(position[0]) && position[0] >= -180 && position[0] <= 180
  && isFiniteNumber(position[1]) && position[1] >= -90 && position[1] <= 90;

const isClosedRing = (ring) => Array.isArray(ring)
  && ring.length >= 4
  && ring.every(isPosition)
  && JSON.stringify(ring[0]) === JSON.stringify(ring[ring.length - 1]);

const isRingSet = (polygon) => Array.isArray(polygon) && polygon.length > 0 && polygon.every(isClosedRing);

const countVertices = (rings) => rings.reduce((total, ring) => total + (Array.isArray(ring) ? ring.length : 0), 0);

const isWinterGeometry = (value) => {
  if (!isRecord(value) || !hasOnlyKeys(value, GEOMETRY_KEYS)) return false;
  if (!Array.isArray(value.coordinates) || value.coordinates.length === 0) return false;
  if (value.type === 'Polygon') {
    return value.coordinates.every(isClosedRing) && countVertices(value.coordinates) <= MAX_WINTER_AREA_VERTICES;
  }
  if (value.type === 'MultiPolygon') {
    const total = value.coordinates.reduce((sum, polygon) => sum + countVertices(Array.isArray(polygon) ? polygon : []), 0);
    return value.coordinates.every(isRingSet) && total <= MAX_WINTER_AREA_VERTICES;
  }
  return false;
};

const isWinterArea = (value) => isRecord(value)
  && hasOnlyKeys(value, AREA_KEYS)
  && isId(value.id)
  && isId(value.layerId)
  && isNullableId(value.windowId)
  && isNullableId(value.categoryId)
  && (value.threshold === null || isFiniteNumber(value.threshold))
  && isIsoTime(value.createdAt)
  && isIsoTime(value.updatedAt)
  && isWinterGeometry(value.geometry);

const isWinterTimelineEntry = (value) => isRecord(value)
  && hasOnlyKeys(value, TIMELINE_KEYS)
  && isId(value.id)
  && isNullableId(value.windowId)
  && isIsoTime(value.at)
  && isBoundedText(value.title, MAX_WINTER_NAME_LENGTH)
  && (value.detail === undefined || (typeof value.detail === 'string' && value.detail.length <= MAX_WINTER_TIMELINE_DETAIL_LENGTH));

const isWinterTitle = (value) => value === undefined || (typeof value === 'string' && value.length <= MAX_WINTER_TITLE_LENGTH);

const isWinterForecast = (value) => isRecord(value)
  && hasOnlyKeys(value, FORECAST_KEYS)
  && isEnum(value.amountUnit, ['inches', 'centimeters'])
  && typeof value.discussion === 'string' && value.discussion.length <= MAX_WINTER_DISCUSSION_LENGTH
  && isWinterTitle(value.title)
  && isCollection(value.windows, isWinterWindow)
  && isCollection(value.layers, isWinterLayer)
  && isCollection(value.areas, isWinterArea)
  && isCollection(value.timeline, isWinterTimelineEntry);

/** True when a parsed payload is a complete Winter envelope with a valid forecast. */
const isWinterEnvelope = (payload) => isRecord(payload)
  && hasOnlyKeys(payload, ENVELOPE_KEYS)
  && payload.schemaVersion === WINTER_SCHEMA_VERSION
  && payload.workspaceId === 'winter'
  && isWinterForecast(payload.forecast);

/** Parses the payload JSON, returning undefined for anything that is not a JSON object. */
const parsePayloadObject = (payloadJson) => {
  try {
    const parsed = JSON.parse(payloadJson);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Checks a cloud-cycle payload against its metadata.
 *
 * - An untagged payload is a legacy Severe or Custom save. It must not claim
 *   the Winter workspace in metadata.
 * - A Winter payload needs metadata workspaceId 'winter', the flag on for this
 *   target, and a valid Winter envelope. Anything else fails closed.
 * - Other tagged payloads must agree with metadata.workspaceId when metadata
 *   carries one. Envelopes saved before metadata carried the owner still load.
 */
const isValidCloudCyclePayload = ({ payloadJson, metadata, winterEnabled = false }) => {
  const payload = parsePayloadObject(payloadJson);
  if (!payload) return false;
  const metadataOwner = metadata?.workspaceId;
  if (!('workspaceId' in payload)) return metadataOwner !== 'winter';
  const payloadOwner = payload.workspaceId;
  if (!WORKSPACE_IDS.includes(payloadOwner)) return false;
  if (payloadOwner === 'winter') {
    return winterEnabled === true && metadataOwner === 'winter' && isWinterEnvelope(payload);
  }
  return metadataOwner === undefined || metadataOwner === payloadOwner;
};

module.exports = {
  isValidCloudCyclePayload,
};
