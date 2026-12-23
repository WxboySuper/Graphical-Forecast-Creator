/**
 * Owns forecast persistence and interchange boundaries: serialization, legacy hydration,
 * import validation, discussion grouping, and ZIP/package downloads. Callers use this
 * module for stable file formats and compatibility behavior; Redux state and UI lifecycle
 * decisions remain outside this utility layer.
 */
import JSZip from 'jszip';
import { OutlookData, GFCForecastSaveData, ForecastCycle, DayType, OutlookDay, DiscussionData, SerializedOutlookData, OutlookType, CycleMetadata } from '../types/outlooks';
import { compileDiscussionToText } from './discussionUtils';
import {
  getDiscussionForGrouping,
  getDiscussionGroupings,
  getDiscussionOwnerDay,
  hasDiscussionContent,
  isValidDiscussionGroupings,
  normalizeDiscussionGroupings,
} from './discussionGrouping';
import { coerceOutlookProbabilityMap } from './outlookMapCoercion';
import { completionMetadataFromForecastCycle } from './forecastCompletionMetadata';
import { deserializeForecastCycleDays, normalizeForecastCurrentDay } from './forecastCycleDeserialize';
import { getWorkflowTemplateById } from '../components/ForecastWorkflow/workflowTemplates';
import { buildWorkflowExportPackage, isWorkflowExportPackage, type WorkflowExportScope } from './workflowPackage';
import { declaresWorkspaceEnvelope, isWorkspaceSaveEnvelope, getForecastDataFromWorkspacePayload, createForecastWorkspaceSave } from './forecastWorkspaceEnvelope';
import { flag } from '../config/flags';
import { MAX_IMPORT_BYTES, validateForecastImport, validateImportFileBytes } from './forecastImportValidation';
import { INVALID_JSON_IMPORT_MESSAGE, INVALID_PACKAGE_IMPORT_MESSAGE, plainImportError } from './importParseErrors';

export { MAX_IMPORT_BYTES } from './forecastImportValidation';

const CURRENT_VERSION = '1.0.0';

/** Downloads a browser Blob and releases its temporary object URL after the click. */
export const downloadBlob = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 0);
};

/** Reads bytes when the browser File implementation exposes arrayBuffer. */
const readFileBytes = async (file: File): Promise<Uint8Array | undefined> => {
  if (typeof file.arrayBuffer !== 'function') return undefined;
  return new Uint8Array(await file.arrayBuffer());
};

/** Detects ZIP packages from browser metadata or their standard magic bytes. */
const isZipImport = (file: File, bytes?: Uint8Array): boolean => [
  file.name.toLowerCase().endsWith('.zip'),
  file.type === 'application/zip',
  bytes?.[0] === 0x50 && bytes?.[1] === 0x4b,
].includes(true);

/** Node-style stream surface JSZip emits through its internal stream helper. */
interface PackageEntryStream {
  on(event: 'data', handler: (chunk: Uint8Array) => void): PackageEntryStream;
  on(event: 'error', handler: (error: unknown) => void): PackageEntryStream;
  on(event: 'end', handler: () => void): PackageEntryStream;
  pause(): void;
  resume(): void;
}

/** JSZip keeps internalStream out of its public type surface, so widen the entry locally. */
type StreamableZipEntry = JSZip.JSZipObject & {
  internalStream: (type: 'uint8array') => PackageEntryStream;
};

/** Expands one ZIP entry while enforcing the byte budget as output arrives. */
const expandPackageEntry = async (entry: JSZip.JSZipObject): Promise<string> => {
  const declaredSize = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
  const maxLabel = `${MAX_IMPORT_BYTES / 1024 / 1024} MB`;
  const oversizedError = () => new Error(
    `Expanded forecast package is too large. The maximum supported size is ${maxLabel}.`,
  );
  if (declaredSize !== undefined && declaredSize > MAX_IMPORT_BYTES) {
    throw oversizedError();
  }

  const expanded = await new Promise<Uint8Array>((resolve, reject) => {
    const stream = (entry as StreamableZipEntry).internalStream('uint8array');
    const chunks: Uint8Array[] = [];
    let byteLength = 0;
    let settled = false;

    const rejectOnce = (error: unknown) => {
      if (settled) return;
      settled = true;
      stream.pause();
      reject(error instanceof Error ? error : new Error(String(error)));
    };

    stream.on('data', (chunk: Uint8Array) => {
      if (settled) return;
      byteLength += chunk.byteLength;
      if (byteLength > MAX_IMPORT_BYTES) {
        rejectOnce(oversizedError());
        return;
      }
      chunks.push(chunk);
    });
    stream.on('error', rejectOnce);
    stream.on('end', () => {
      if (settled) return;
      settled = true;
      const result = new Uint8Array(byteLength);
      let offset = 0;
      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.byteLength;
      }
      resolve(result);
    });
    stream.resume();
  });

  return new TextDecoder().decode(expanded);
};

/** Returns a canonical JSON string with object keys sorted so key order cannot mask differences. */
const toCanonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map((item) => toCanonicalJson(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, entryValue]) => `${JSON.stringify(key)}:${toCanonicalJson(entryValue)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

/** Checks that the optional copy of the forecast agrees with the package manifest. */
const assertPackageFallbackMatches = async (manifest: unknown, zip: JSZip): Promise<void> => {
  const fallbackEntry = zip.file('forecast_cycle.json');
  if (!fallbackEntry) return;

  const fallback = JSON.parse(await expandPackageEntry(fallbackEntry)) as unknown;
  const manifestForecast = (manifest as { forecast?: unknown } | null)?.forecast;
  if (manifestForecast === undefined) return;
  if (toCanonicalJson(manifestForecast) !== toCanonicalJson(fallback)) {
    throw new Error('workflow_package.json does not match forecast_cycle.json.');
  }
};

/** Parses the package manifest, keeping the raw parser text out of the user-facing message. */
const parsePackageManifest = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw plainImportError(INVALID_PACKAGE_IMPORT_MESSAGE, error);
  }
};

/** Extracts the required manifest while preserving the streaming size gate. */
const readForecastPackage = async (file: File, bytes?: Uint8Array): Promise<unknown> => {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes ?? file);
  } catch (error) {
    throw plainImportError(INVALID_PACKAGE_IMPORT_MESSAGE, error);
  }
  const manifestEntry = zip.file('workflow_package.json');
  if (!manifestEntry) {
    throw new Error('Package is missing workflow_package.json.');
  }

  const manifest = await parsePackageManifest(await expandPackageEntry(manifestEntry));
  await assertPackageFallbackMatches(manifest, zip);
  return manifest;
};
/** Parses a plain JSON forecast from already-read bytes or the File text API. */
const readForecastJson = async (file: File, bytes?: Uint8Array): Promise<unknown> => {
  const text = bytes ? new TextDecoder().decode(bytes) : await file.text();
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw plainImportError(INVALID_JSON_IMPORT_MESSAGE, error);
  }
};

/** Reads either a plain forecast JSON file or a GFC workflow ZIP package. */
export const readForecastImportFile = async (file: File): Promise<unknown> => {
  const bytes = await readFileBytes(file);
  const byteGate = validateImportFileBytes(bytes);
  if (!byteGate.ok) {
    throw new Error(byteGate.reason);
  }
  if (flag('customProducts') && isZipImport(file, bytes)) return readForecastPackage(file, bytes);
  return readForecastJson(file, bytes);
};

/** Converts a Map into JSON-friendly entry tuples. */
const mapToArray = <K, V>(m: Map<K, V>): [K, V][] =>
  m instanceof Map ? Array.from(m.entries()) : [];

/** Restores an outlook probability map from its supported serialized forms. */
const deserializeOutlookMap = <K extends string, V>(
  value: [K, V][] | Record<string, V> | Map<K, V> | undefined,
): Map<K, V> | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }

  const coerced = coerceOutlookProbabilityMap(value);
  return (coerced as Map<K, V> | null) ?? new Map<K, V>();
};

/** Creates a safe, deterministic, collision-free discussion filename for a ZIP archive. */
export const createUniqueDiscussionEntryName = (
  identifier: string,
  usedNames: Set<string>,
): string => {
  const safeIdentifier = identifier
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^\.+/, '')
    .replace(/^-+|-+$/g, '')
    || 'discussion';
  const baseName = `discussion_${safeIdentifier}`;
  let name = `${baseName}.txt`;
  let suffix = 2;
  while (usedNames.has(name)) {
    name = `${baseName}-${suffix}.txt`;
    suffix += 1;
  }
  usedNames.add(name);
  return name;
};

// Types for serialization helper
type SerializedDay = {
  day: DayType;
  metadata: {
    issueDate: string;
    validDate: string;
    issuanceTime: string;
    lowProbabilityOutlooks?: OutlookType[];
    createdAt?: string;
    lastModified?: string;
  };
  data: SerializedOutlookData;
  customLayers?: OutlookDay['customLayers'];
  discussion?: DiscussionData;
};

// Helper to create empty outlook based on day type
/** Converts one outlook day into its JSON-compatible representation. */
const serializeOutlookDay = (outlookDay: OutlookDay): SerializedDay => {
  const serializedData: SerializedOutlookData = {};
  const mapFields: (keyof OutlookData)[] = ['tornado', 'wind', 'hail', 'totalSevere', 'day4-8', 'categorical'];
  mapFields.forEach((field) => {
    const map = outlookDay.data[field];
    if (map) serializedData[field] = mapToArray(map);
  });
  return {
    day: outlookDay.day,
    metadata: { ...outlookDay.metadata, lowProbabilityOutlooks: outlookDay.metadata.lowProbabilityOutlooks || [], ...(outlookDay.metadata.outlookOpacities ? { outlookOpacities: outlookDay.metadata.outlookOpacities } : {}) },
    data: serializedData,
    ...(outlookDay.customLayers ? { customLayers: JSON.parse(JSON.stringify(outlookDay.customLayers)) as OutlookDay['customLayers'] } : {}),
    discussion: outlookDay.discussion,
  };
};

/** Creates empty Map-backed outlook fields appropriate for a forecast day. */
const createBaseOutlookData = (day: DayType): OutlookData => {
  if (day === 1 || day === 2) return { tornado: new Map(), wind: new Map(), hail: new Map(), categorical: new Map() };
  if (day === 3) return { totalSevere: new Map(), categorical: new Map() };
  return { 'day4-8': new Map() };
};

/** Creates a new empty outlook day with current metadata timestamps. */
const createEmptyOutlook = (day: DayType): OutlookDay => {
  const baseData = createBaseOutlookData(day);
  return {
    day,
    data: baseData,
    metadata: {
      issueDate: new Date().toISOString(),
      validDate: new Date().toISOString(),
      issuanceTime: '0600',
      createdAt: new Date().toISOString(),
      lastModified: new Date().toISOString(),
      lowProbabilityOutlooks: []
    }
  };
};

/**
 * Serializes the current ForecastCycle into a JSON-compatible format.
 * When `cycleMetadata` is provided, the output is tagged with v2 workflow metadata.
 */
export const serializeForecast = (
  forecastCycle: ForecastCycle,
  mapView: { center: [number, number]; zoom: number },
  cycleMetadata?: CycleMetadata
): GFCForecastSaveData => {
  const serializedDays: Partial<Record<DayType, SerializedDay>> = {};
  
  (Object.keys(forecastCycle.days) as unknown as DayType[]).forEach((day) => {
    const outlookDay = forecastCycle.days[day];
    if (outlookDay) serializedDays[day] = serializeOutlookDay(outlookDay);
  });

  const result: GFCForecastSaveData = {
    version: CURRENT_VERSION,
    type: 'forecast-cycle',
    timestamp: new Date().toISOString(),
    forecastCycle: {
      days: serializedDays,
      currentDay: forecastCycle.currentDay,
      cycleDate: forecastCycle.cycleDate,
      ...(isValidDiscussionGroupings(forecastCycle.discussionGroupings)
        ? { discussionGroupings: normalizeDiscussionGroupings(forecastCycle.discussionGroupings) }
        : {}),
      ...completionMetadataFromForecastCycle(forecastCycle),
    },
    mapView,
    ...(cycleMetadata ? { cycleMetadata } : {}),
  };

  return result;
};

/** Migrates the legacy single-outlook save format into a day-one forecast cycle. */
const deserializeLegacyForecast = (data: GFCForecastSaveData): ForecastCycle => {
  const day1 = createEmptyOutlook(1);
  const outlooks = data.outlooks;
  if (outlooks) {
    day1.data = Object.fromEntries(
      (['tornado', 'wind', 'hail', 'categorical'] as const)
        .filter((field) => outlooks[field])
        .map((field) => [field, deserializeOutlookMap(outlooks[field])]),
    ) as OutlookData;
  }
  return { days: { 1: day1 }, currentDay: 1, cycleDate: new Date().toISOString().split('T')[0] };
};

/**
 * Deserializes the saved JSON data back into ForecastCycle.
 * Handles migration from single-day format and v1.0.0 cycleMetadata embedding.
 */
const deserializeWorkspaceEnvelope = (data: unknown): ForecastCycle => {
  if (!isWorkspaceSaveEnvelope(data)) {
    throw new Error('This forecast envelope is not a valid workspace save.');
  }
  return deserializeForecast(data.forecast);
};

const deserializeForecastData = (forecastData: GFCForecastSaveData): ForecastCycle => {
  if (!forecastData.forecastCycle) return deserializeLegacyForecast(forecastData);
  const cycle = forecastData.forecastCycle;
  const days = deserializeForecastCycleDays(cycle);
  return {
    days,
    currentDay: normalizeForecastCurrentDay(cycle.currentDay, days),
    cycleDate: cycle.cycleDate,
    ...(isValidDiscussionGroupings(cycle.discussionGroupings)
      ? { discussionGroupings: normalizeDiscussionGroupings(cycle.discussionGroupings) }
      : {}),
    ...completionMetadataFromForecastCycle(cycle),
  };
};

export const deserializeForecast = (data: GFCForecastSaveData | unknown): ForecastCycle => {
  if (isWorkflowExportPackage(data)) return deserializeForecast(data.forecast);
  // A declared envelope must pass the strict validator before it is unwrapped.
  // Falling through instead would hand the caller an empty day-one cycle with
  // no indication that the real forecast was discarded.
  if (declaresWorkspaceEnvelope(data)) return deserializeWorkspaceEnvelope(data);
  if (!data || typeof data !== 'object') return deserializeLegacyForecast({} as GFCForecastSaveData);
  return deserializeForecastData(data as GFCForecastSaveData);
};

/** Creates a deep forecast-cycle clone while preserving Map-backed outlook data. */
export const cloneForecastCycle = (forecastCycle: ForecastCycle): ForecastCycle =>
  deserializeForecast(
    serializeForecast(forecastCycle, {
      center: [0, 0],
      zoom: 0,
    })
  );

/**
 * Validates that the input data conforms to the GFCForecastSaveData schema.
 *
 * The check is bounded and schema-aware: oversized files, excessive nesting,
 * oversized arrays/strings, unsupported geometry types, and non-finite or
 * excessive coordinates are rejected before any state mutation. The boolean
 * return preserves the existing call contract.
 */
export const validateForecastData = (data: unknown): data is GFCForecastSaveData =>
  validateForecastImport(data).ok;

/**
 * Validates imported forecast data and returns an actionable failure reason
 * when it is rejected. Returns null for valid documents, and narrows the input
 * type so callers can deserialize safely after validation.
 *
 * The shared validator already unwraps workflow packages, so the outer owner is
 * checked on the way through instead of being skipped.
 */
export const validateForecastDataReason = (data: unknown): string | null => {
  const result = validateForecastImport(data);
  return result.ok ? null : (result.reason ?? 'Invalid forecast data format.');
};

/**
 * Triggers a download of the workspace envelope for the serialized forecast data.
 * When `cycleMetadata` is provided, the export keeps the active workflow
 * metadata so a re-import can restore the workflow session.
 *
 * The owner is a required argument: this helper exists next to the bare legacy
 * writer, and requiring an owner is what keeps it from producing a payload that
 * carries no workspace identity.
 */
export const exportForecastToJson = (
  workspaceId: import('../config/forecastWorkspaces').ForecastWorkspaceId,
  forecastCycle: ForecastCycle,
  mapView: { center: [number, number]; zoom: number },
  cycleMetadata?: CycleMetadata
) => {
  const data = createForecastWorkspaceSave(workspaceId, serializeForecast(forecastCycle, mapView, cycleMetadata));
  const jsonString = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json' });
  
  const now = new Date();
  const timestamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `gfc-forecast-${timestamp}.json`;
  downloadBlob(blob, filename);
};

/** Adds a non-empty discussion to the package using a collision-free entry name. */
interface DiscussionZipEntry {
  discussion: DiscussionData | undefined;
  day: DayType;
  identifier: string;
}

/** Adds a non-empty discussion to a ZIP and records its exported day. */
const addDiscussionToZip = (
  zip: JSZip,
  usedEntryNames: Set<string>,
  exportedDays: Set<DayType>,
  entry: DiscussionZipEntry,
): void => {
  const { discussion, day, identifier } = entry;
  if (!discussion || !hasDiscussionContent(discussion)) return;
  zip.file(createUniqueDiscussionEntryName(identifier, usedEntryNames), compileDiscussionToText(discussion, day));
  exportedDays.add(day);
};

/** Adds only discussions belonging to the forecast scope represented by the package. */
const addPackageDiscussions = (
  zip: JSZip,
  forecast: GFCForecastSaveData,
  cycleMetadata: CycleMetadata | undefined,
): void => {
  const exportedForecastCycle = deserializeForecast(forecast);
  const workflowTemplate = cycleMetadata ? getWorkflowTemplateById(cycleMetadata.workflowId) : undefined;
  const hasStandardWorkflowGrouping = workflowTemplate?.groupings.some((grouping) =>
    grouping === 'day1' || grouping === 'day2' || grouping === 'day3' || grouping === 'day4-8',
  );
  const hasValidPersistedGrouping = isValidDiscussionGroupings(exportedForecastCycle.discussionGroupings);
  const exportedDays = new Set<DayType>();
  const usedEntryNames = new Set<string>(['forecast_cycle.json']);

  if (hasValidPersistedGrouping || hasStandardWorkflowGrouping) {
    getDiscussionGroupings(exportedForecastCycle, workflowTemplate).forEach((grouping) => {
      const ownerDay = getDiscussionOwnerDay(exportedForecastCycle, grouping);
      addDiscussionToZip(zip, usedEntryNames, exportedDays, {
        discussion: getDiscussionForGrouping(exportedForecastCycle, grouping),
        day: ownerDay,
        identifier: grouping.id,
      });
    });
  }

  (Object.keys(exportedForecastCycle.days) as unknown as DayType[])
    .sort((a, b) => a - b)
    .forEach((day) => {
      if (!exportedDays.has(day)) {
        addDiscussionToZip(zip, usedEntryNames, exportedDays, {
          discussion: exportedForecastCycle.days[day]?.discussion,
          day,
          identifier: `day${day}`,
        });
      }
    });
};

/** Bundles the forecast JSON and all day discussions into a single .zip package. */
export const downloadGfcPackage = async (
  forecastCycle: ForecastCycle,
  mapView: { center: [number, number]; zoom: number },
  cycleMetadata: CycleMetadata | undefined,
  scope: WorkflowExportScope,
  workspaceId: import('../config/forecastWorkspaces').ForecastWorkspaceId,
): Promise<void> => {
  const zip = new JSZip();

  // 1. Forecast JSON. Both entries carry the same workspace envelope so the
  // manifest, its fallback copy, and the package label all name one owner.
  const pkg = buildWorkflowExportPackage({ scope, forecast: serializeForecast(forecastCycle, mapView, cycleMetadata), cycleMetadata, workspaceId });
  zip.file('forecast_cycle.json', JSON.stringify(pkg.forecast, null, 2));
  zip.file('workflow_package.json', JSON.stringify(pkg, null, 2));
  addPackageDiscussions(zip, getForecastDataFromWorkspacePayload(pkg.forecast), cycleMetadata);

  const blob = await zip.generateAsync({ type: 'blob' });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `gfc-${scope}-package-${timestamp}.zip`;
  downloadBlob(blob, filename);
};
