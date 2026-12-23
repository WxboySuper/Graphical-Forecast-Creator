/**
 * Forecast-import validation entry point. It enforces byte, depth, string, and
 * feature limits before an imported forecast is accepted by the application.
 */
import {
  MAX_ARRAY_ITEMS,
  MAX_IMPORT_BYTES,
  MAX_NESTING_DEPTH,
  MAX_OBJECT_KEYS,
  MAX_STRING_LENGTH,
  fail,
  type ImportValidationResult,
} from './forecastValidationTypes';
import { validateForecastCycle, validateLegacyOutlooks } from './forecastOutlookValidation';
import { getForecastWorkspace } from '../config/forecastWorkspaces';
import {
  declaresWorkspaceEnvelope,
  isRecord,
  isWorkspaceSaveEnvelope,
} from './forecastWorkspaceEnvelope';
import { WINTER_EXPORT_FORMAT } from '../components/Winter/core/winterModel';

/**
 * Bounded, schema-aware validation for imported forecast files.
 *
 * The previous gate was shallow (`Boolean(data.forecastCycle || data.outlooks)`),
 * so deeply nested, oversized, or pathological payloads could reach
 * normalization or Redux state. This module validates the whole parsed tree
 * against explicit bounds BEFORE any state mutation:
 *
 * - a byte gate on the raw file,
 * - nesting and array/string bounds,
 * - supported GeoJSON geometry types,
 * - finite coordinates and per-ring/coordinate counts.
 *
 * Validation is intentionally independent of deserialization so invalid input
 * can never partially mutate the active forecast.
 */

/** Shown when a Winter file is imported into a workspace that cannot hold it. */
const WINTER_FILE_IMPORT_MESSAGE = 'This file belongs to the Winter workspace. Open Winter to import it.';

/** Bounds-check the raw import file bytes before parsing. */
export const validateImportFileBytes = (bytes: Uint8Array | ArrayBuffer | undefined | null): ImportValidationResult => {
  if (bytes == null) return { ok: true };
  const byteLength = bytes.byteLength;
  if (byteLength > MAX_IMPORT_BYTES) {
    return fail(`File is too large (${(byteLength / 1024 / 1024).toFixed(1)} MB); the maximum supported size is ${MAX_IMPORT_BYTES / 1024 / 1024} MB.`);
  }
  return { ok: true };
};

/**
 * Recursively enforces string-length and nesting bounds over the parsed tree.
 * The outlook maps are validated structurally on top of these generic bounds.
 */
function validateTreeBounds(
  value: unknown,
  depth: number,
): ImportValidationResult | null {
  if (depth > MAX_NESTING_DEPTH) {
    return fail('Forecast file nests too deeply.');
  }

  if (typeof value === 'string') {
    return value.length > MAX_STRING_LENGTH
      ? fail('Forecast file contains an excessively long string.')
      : null;
  }

  // JSON.parse turns out-of-range numeric literals such as 1e999 into
  // Infinity, and the deserializer copies numbers like mapView.zoom and
  // forecastCycle.currentDay straight into state. Reject every non-finite
  // number here so no consumer has to re-check.
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return fail('Forecast file contains a non-finite number.');
  }

  if (Array.isArray(value)) {
    return validateArrayBounds(value, depth);
  }

  return validateObjectBounds(value, depth);
}

/** Bounds-checks one array and its children. */
function validateArrayBounds(value: unknown[], depth: number): ImportValidationResult | null {
  if (value.length > MAX_ARRAY_ITEMS) {
    return fail('Forecast file contains an excessively large array.');
  }
  for (const item of value) {
    const result = validateTreeBounds(item, depth + 1);
    if (result) return result;
  }
  return null;
}

/** Bounds-checks one plain object and its children. */
function validateObjectBounds(value: unknown, depth: number): ImportValidationResult | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const keys = Object.keys(value);
  if (keys.length > MAX_OBJECT_KEYS) {
    return fail('Forecast file contains an excessively large object.');
  }
  for (const key of keys) {
    const result = validateTreeBounds((value as Record<string, unknown>)[key], depth + 1);
    if (result) return result;
  }
  return null;
}

/** Returns true when the value is a workflow wrapper that embeds a forecast. */
const isWorkflowWrapper = (candidate: { forecast?: unknown }): boolean =>
  candidate.forecast !== undefined && candidate.forecast !== null && typeof candidate.forecast === 'object';

/** Returns true when a workflow package repeats its owner inside the forecast but changes it. */
const hasConflictingWorkspaceOwner = (workspaceId: unknown, forecast: unknown): boolean => {
  if (workspaceId === undefined) return false;
  if (!isRecord(forecast)) return false;
  if (!Object.prototype.hasOwnProperty.call(forecast, 'workspaceId')) return false;
  return workspaceId !== forecast.workspaceId;
};

/** Rejects an explicit owner that this build cannot register. */
const validateDeclaredWorkspaceOwner = (workspaceId: unknown): ImportValidationResult | null => {
  if (workspaceId === undefined) return null;
  return typeof workspaceId === 'string' && getForecastWorkspace(workspaceId)
    ? null
    : fail('This forecast belongs to an unknown workspace.');
};

/** Validates a workspace envelope before recursing into its forecast. */
const validateWorkspaceEnvelope = (data: Record<string, unknown>): ImportValidationResult => {
  // Winter saves are valid files for another workspace, so say that instead of
  // calling them incomplete. Winter's payload is never a Severe forecast.
  if (data.workspaceId === 'winter') return fail(WINTER_FILE_IMPORT_MESSAGE);
  if (!isWorkspaceSaveEnvelope(data)) return fail('This workspace forecast is incomplete or invalid.');
  return validateForecastImport(data.forecast);
};

/** Validates a workflow wrapper and rejects conflicting outer and inner owners. */
const validateWorkflowWrapper = (
  candidate: { forecast?: unknown; workspaceId?: unknown },
): ImportValidationResult => {
  const inner = candidate.forecast;
  const result = validateForecastImport(inner);
  if (!result.ok) return result;
  if (hasConflictingWorkspaceOwner(candidate.workspaceId, inner)) {
    return fail('This workflow package declares a workspace that does not match its forecast.');
  }
  return result;
};

/** Validates a bare legacy forecast after recognized wrappers are unwrapped. */
const validateLegacyForecast = (candidate: { outlooks?: unknown; forecastCycle?: unknown }): ImportValidationResult => {
  if (candidate.outlooks !== undefined) return validateLegacyOutlooks(candidate.outlooks);
  if (candidate.forecastCycle !== undefined) return validateForecastCycle(candidate.forecastCycle);
  return fail('Forecast file is missing forecastCycle or outlooks data.');
};

/**
 * Validates a parsed forecast document before deserialization. This is the
 * single validator used by every forecast import entry point.
 * @param {unknown} data
 * @returns {ImportValidationResult}
 */
// @codescene(disable:"Complex Conditional")
export function validateForecastImport(data: unknown): ImportValidationResult {
  if (!isRecord(data)) {
    return fail('Forecast file is not a valid object.');
  }

  const genericBounds = validateTreeBounds(data, 0);
  if (genericBounds) return genericBounds;

  const candidate = data as {
    forecastCycle?: unknown;
    outlooks?: unknown;
    forecast?: unknown;
    format?: unknown;
    workspaceId?: unknown;
  };

  // A declared owner must resolve before anything is unwrapped. Packages and
  // envelopes both carry one, so checking here means an unknown workspace fails
  // at the validation boundary instead of later in the ownership resolver.
  const ownerError = validateDeclaredWorkspaceOwner(candidate.workspaceId);
  if (ownerError) return ownerError;

  // Workspace save envelope: version, registered owner, and payload shape are
  // all part of the contract. A corrupt envelope is rejected here instead of
  // being unwrapped into an empty cycle downstream. The branch narrows `data`
  // rather than `candidate` so the legacy checks below keep their own types.
  if (declaresWorkspaceEnvelope(data)) {
    return validateWorkspaceEnvelope(data);
  }

  // The JSON file Winter exports has its own format marker and no envelope.
  if (candidate.format === WINTER_EXPORT_FORMAT) return fail(WINTER_FILE_IMPORT_MESSAGE);

  // Workflow package wrapper: validate the embedded forecast payload.
  if (isWorkflowWrapper(candidate)) {
    return validateWorkflowWrapper(candidate);
  }

  return validateLegacyForecast(candidate);
}

export type { ImportValidationResult };
export { MAX_IMPORT_BYTES, MAX_OBJECT_KEYS };

/** Maximum expanded KML payload accepted from a KMZ archive. */
export const MAX_KML_IMPORT_BYTES = 10 * 1024 * 1024;
