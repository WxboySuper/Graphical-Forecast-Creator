/**
 * Server-side schema for a shared forecast snapshot (#2038). The stored snapshot is rebuilt field by field from
 * the request: an unknown key or a wrong shape refuses the whole request, and feature properties are derived from
 * the outlook the feature sits in, so nothing else the client holds is ever published.
 */
export const SHARE_SNAPSHOT_VERSION = 1;
export const DEFAULT_SHARE_DISPLAY_NAME = 'A GFC forecaster';

const MAX_DISPLAY_NAME = 80;
const MAX_SHORT_TEXT = 64;
const MAX_DISCUSSION_TEXT = 20_000;
const MAX_DIY_TEXT = 100_000;
const MAX_MESOSCALE_AREAS = 20;
const MAX_MESOSCALE_TITLE = 200;
const MAX_MESOSCALE_HAZARD = 120;
const MAX_MESOSCALE_POLYGON_VERTICES = 5000;
const MAX_MESOSCALE_LONGITUDE = 180;
const MAX_MESOSCALE_DISCUSSION = 50_000;
const PROBABILITY_LABEL = /^[A-Za-z0-9 %#+.-]{1,16}$/;
const DAY_OUTLOOKS = [
  [1, 2, ['tornado', 'wind', 'hail', 'categorical']],
  [3, 3, ['totalSevere', 'categorical']],
  [4, 8, ['day4-8']],
];
const GUIDED_FIELDS = ['synopsis', 'meteorologicalSetup', 'severeWeatherExpectations', 'timing', 'regionalBreakdown', 'additionalConsiderations'];

class InvalidSnapshot extends Error {}

const ensure = (condition) => { if (!condition) throw new InvalidSnapshot(); };
const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const record = (value, allowedKeys) => {
  ensure(isRecord(value) && Object.keys(value).every((key) => allowedKeys.includes(key)));
  return value;
};

const list = (value) => { ensure(Array.isArray(value)); return value; };

const text = (value, max) => { ensure(typeof value === 'string' && value.length <= max); return value; };

const position = (value) => {
  const [longitude, latitude] = list(value);
  ensure(Number.isFinite(longitude) && Math.abs(longitude) <= 540 && Number.isFinite(latitude) && Math.abs(latitude) <= 90);
  return [longitude, latitude];
};

const ring = (value) => {
  ensure(list(value).length >= 4);
  const positions = value.map(position);
  const [first, last] = [positions[0], positions[positions.length - 1]];
  ensure(first[0] === last[0] && first[1] === last[1]);
  return positions;
};
const polygon = (value) => { ensure(list(value).length > 0); return value.map(ring); };

const geometry = (value) => {
  ensure(isRecord(value));
  if (value.type === 'Polygon') return { type: 'Polygon', coordinates: polygon(value.coordinates) };
  ensure(value.type === 'MultiPolygon' && list(value.coordinates).length > 0);
  return { type: 'MultiPolygon', coordinates: value.coordinates.map(polygon) };
};

const feature = (value, outlookType, probability) => {
  ensure(isRecord(value) && value.type === 'Feature');
  return {
    type: 'Feature',
    geometry: geometry(value.geometry),
    properties: { outlookType, probability, isSignificant: value.properties?.isSignificant === true },
  };
};

const outlookEntries = (value, outlookType) => list(value).map((entry) => {
  ensure(list(entry).length === 2);
  const [probability, features] = entry;
  ensure(typeof probability === 'string' && PROBABILITY_LABEL.test(probability));
  return [probability, list(features).map((item) => feature(item, outlookType, probability))];
});

const outlooks = (value, allowedTypes) => Object.fromEntries(
  Object.entries(record(value, allowedTypes))
    .map(([type, entries]) => [type, outlookEntries(entries, type)])
    .filter(([, entries]) => entries.length > 0),
);

const lowProbabilityOutlooks = (value, allowedTypes) => list(value).map((type) => {
  ensure(allowedTypes.includes(type));
  return type;
});

const outlookOpacities = (value, allowedTypes) => Object.fromEntries(
  Object.entries(record(value, allowedTypes)).map(([type, opacity]) => {
    ensure(Number.isFinite(opacity) && opacity >= 0 && opacity <= 1);
    return [type, opacity];
  }),
);

const guidedContent = (value) => {
  record(value, GUIDED_FIELDS);
  return Object.fromEntries(GUIDED_FIELDS.map((field) => [field, text(value[field] ?? '', MAX_DISCUSSION_TEXT)]));
};

/** The published author is the chosen display name, never the forecaster name stored with the draft. */
const discussion = (value, displayName) => {
  record(value, ['mode', 'validStart', 'validEnd', 'diyContent', 'guidedContent']);
  ensure(value.mode === 'diy' || value.mode === 'guided');
  return {
    mode: value.mode,
    validStart: text(value.validStart, MAX_SHORT_TEXT),
    validEnd: text(value.validEnd, MAX_SHORT_TEXT),
    forecasterName: displayName,
    ...(value.diyContent === undefined ? {} : { diyContent: text(value.diyContent, MAX_DIY_TEXT) }),
    ...(value.guidedContent === undefined ? {} : { guidedContent: guidedContent(value.guidedContent) }),
  };
};

const forecastDay = (value, displayName) => {
  record(value, ['day', 'validDate', 'issueDate', 'issuanceTime', 'outlooks', 'lowProbabilityOutlooks', 'outlookOpacities', 'discussion']);
  const range = DAY_OUTLOOKS.find(([first, last]) => Number.isInteger(value.day) && value.day >= first && value.day <= last);
  ensure(range);
  const allowedTypes = range[2];
  return {
    day: value.day,
    validDate: text(value.validDate, MAX_SHORT_TEXT),
    issueDate: text(value.issueDate, MAX_SHORT_TEXT),
    issuanceTime: text(value.issuanceTime, MAX_SHORT_TEXT),
    outlooks: outlooks(value.outlooks, allowedTypes),
    ...(value.lowProbabilityOutlooks === undefined ? {} : { lowProbabilityOutlooks: lowProbabilityOutlooks(value.lowProbabilityOutlooks, allowedTypes) }),
    ...(value.outlookOpacities === undefined ? {} : { outlookOpacities: outlookOpacities(value.outlookOpacities, allowedTypes) }),
    ...(value.discussion === undefined ? {} : { discussion: discussion(value.discussion, displayName) }),
  };
};

const chosenDisplayName = (value = '') => {
  const name = text(value, 500).trim();
  // "@" is refused so an email address can never be published as a name.
  // eslint-disable-next-line no-control-regex
  ensure(name.length <= MAX_DISPLAY_NAME && !/[@\u0000-\u001f\u007f]/.test(name));
  return name || DEFAULT_SHARE_DISPLAY_NAME;
};

const areaTime = (value) => {
  ensure(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(text(value, 64)));
  ensure(Number.isFinite(Date.parse(value)));
  return value;
};

const areaPolygon = (value) => {
  record(value, ['type', 'coordinates']);
  ensure(value.type === 'Polygon');
  const coordinates = polygon(value.coordinates);
  const points = value.coordinates.flat();
  ensure(points.length <= MAX_MESOSCALE_POLYGON_VERTICES
    && points.every(point => point.length === 2 && Math.abs(point[0]) <= MAX_MESOSCALE_LONGITUDE));
  return { type: 'Polygon', coordinates };
};

const sharedArea = (value) => {
  record(value, ['title', 'hazard', 'confidence', 'validStart', 'validEnd', 'geometry']);
  const title = text(value.title, MAX_MESOSCALE_TITLE);
  const hazard = text(value.hazard, MAX_MESOSCALE_HAZARD);
  ensure(title.trim() && hazard.trim());
  const validStart = areaTime(value.validStart);
  const validEnd = areaTime(value.validEnd);
  ensure(Date.parse(validStart) <= Date.parse(validEnd));
  const { confidence } = value;
  if (confidence !== undefined) ensure(Number.isFinite(confidence) && confidence >= 0 && confidence <= 100);
  return { title, hazard, confidence, validStart, validEnd, geometry: areaPolygon(value.geometry) };
};

const mesoscaleSnapshot = (value) => {
  record(value, ['schemaVersion', 'workspaceId', 'areas', 'discussion']);
  ensure(value.schemaVersion === SHARE_SNAPSHOT_VERSION && list(value.areas).length <= MAX_MESOSCALE_AREAS);
  const areas = value.areas.map(sharedArea);
  const discussion = text(value.discussion, MAX_MESOSCALE_DISCUSSION);
  ensure(areas.length || discussion.trim());
  return { schemaVersion: SHARE_SNAPSHOT_VERSION, workspaceId: 'mesoscale', areas, discussion };
};

const forecastSnapshot = (value, displayName) => {
  record(value, ['schemaVersion', 'workspaceId', 'cycleDate', 'days']);
  ensure(value.schemaVersion === SHARE_SNAPSHOT_VERSION && value.workspaceId === 'severe');
  ensure(typeof value.cycleDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.cycleDate));
  ensure(list(value.days).length >= 1 && value.days.length <= 8);
  const days = value.days.map((item) => forecastDay(item, displayName)).sort((left, right) => left.day - right.day);
  ensure(new Set(days.map((item) => item.day)).size === days.length);
  return { schemaVersion: SHARE_SNAPSHOT_VERSION, workspaceId: 'severe', cycleDate: value.cycleDate, days };
};

/** Returns `{ displayName, snapshot }` rebuilt from a create request, or null when the request is not acceptable. */
export function parseShareRequest(body, allowMesoscale = false) {
  try {
    record(body, ['displayName', 'snapshot']);
    const displayName = chosenDisplayName(body.displayName);
    if (allowMesoscale && body.snapshot?.workspaceId === 'mesoscale') {
      return { displayName, snapshot: mesoscaleSnapshot(body.snapshot) };
    }
    return { displayName, snapshot: forecastSnapshot(body.snapshot, displayName) };
  } catch (error) {
    if (error instanceof InvalidSnapshot) return null;
    throw error;
  }
}
