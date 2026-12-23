/**
 * Firestore gateway for hosted forecast cycles.
 *
 * This module translates cloud-cycle records to and from the Firestore schema,
 * scopes every operation to the authenticated user, and exposes save/load/
 * rename/delete/list/subscribe primitives. UI hooks own permission and status
 * policy; this service owns transport and record-shape boundaries.
 */
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, onSnapshot, query, setDoc, updateDoc, where, db } from '../auth/firebaseDataAdapter';
import { v4 as uuidv4 } from 'uuid';
import { firebaseAuthBackend } from '../auth/firebaseAuthBackend';
import { CloudCycleMetadata, CloudCycle, CloudOperationResult } from '../types/cloudCycles';
import { GFCForecastSaveData } from '../types/outlooks';
import type { CloudCyclePayload } from '../utils/forecastWorkspaceEnvelope';
import { isWorkspaceSaveEnvelope } from '../utils/forecastWorkspaceEnvelope';
import { isWinterWorkspaceSave } from '../utils/forecastWorkspacePersistence';
import type { CycleMetadata } from '../types/workflow';
import { boundWorkflowMetadataForPersistence, isValidWorkflowMetadata } from './workflowMetadataContract';
import { SavedCycleStats } from '../store/forecastSlice';
import { validateForecastData } from '../utils/fileUtils';
import { DEFAULT_FORECAST_WORKSPACE, resolveStoredWorkspaceId, type ForecastWorkspaceId } from '../config/forecastWorkspaces';
import { fetchBetaApi, isBetaSessionInitializing } from '../auth/clerkAuthBackend';
import { getSelectedAuthBackend } from '../auth/authBackendSelection';

const LEGACY_USER_SETTINGS_COLLECTION = 'userSettings';
const CLOUD_CYCLES_COLLECTION = 'cloudCycles';
const PAYLOAD_SUBCOLLECTION = 'payload';
const PAYLOAD_DOC_ID = 'payload';
const LEGACY_DELETE_BLOCKED = 'This is an older cloud copy that cannot be deleted on its own while other older copies exist.';
const LEGACY_DELETE_HIDDEN_BLOCKED = 'This older cloud copy is stored with older entries the library cannot show. Deleting it would remove those too, so nothing was deleted.';
const LEGACY_RENAME_BLOCKED = 'This is an older cloud copy that cannot be renamed. Load it and save it as a new cycle instead.';

/** Metadata-only Firestore document shape; the forecast payload lives in the `payload` subcollection. */
interface CloudCycleDocument extends CloudCycleMetadata {
  payloadBytes: number;
  /** v2 workflow metadata serialized as JSON in the Firestore document. */
  workflowMetadata?: CycleMetadata;
}

/** Firestore shape for the single payload document stored per cloud cycle. */
interface CloudCyclePayloadDocument {
  payloadJson: string;
  payloadBytes: number;
}

interface NormalizeMetadataParams {
  cycleId: string;
  rawMetadata: Record<string, unknown> | undefined;
  fallbackUserId: string;
}

interface NormalizeCloudCycleRecordParams {
  cycleId: string;
  rawRecord: unknown;
  fallbackUserId: string;
  /** Parsed payload from the subcollection; falls back to a legacy inline value when omitted. */
  payload?: CloudCyclePayload;
}

interface NormalizeCloudCycleMetadataRecordParams {
  cycleId: string;
  rawRecord: unknown;
  fallbackUserId: string;
}

interface ReadCloudCyclesFromQueryParams {
  snapshot: { docs: Array<{ id: string; data: () => unknown }> };
  fallbackUserId: string;
}

interface UserCycleLookupParams {
  userId: string;
  cycleId: string;
}

interface UserIdParams {
  userId: string;
}

interface CycleIdParams {
  cycleId: string;
}

interface CreateCycleIdParams {
  userId: string;
  cycleDate: string;
}

interface ListCloudCyclesParams {
  userId: string;
}

interface RenameCloudCycleParams extends UserCycleLookupParams {
  newLabel: string;
}

interface CloudCycleSubscriptionParams {
  userId: string;
  onUpdate: (cycles: CloudCycleMetadata[]) => void;
  onError?: (error: Error) => void;
}

interface SaveCloudCycleParams {
  userId: string;
  label: string;
  cycleDate: string;
  stats: SavedCycleStats;
  payload: CloudCyclePayload;
  workspaceId?: ForecastWorkspaceId;
  workflowMetadata?: CycleMetadata;
  isReadOnly?: boolean;
  existingId?: string;
}

/** Sends a normalized cloud cycle payload to the authenticated API. */
const postCloudCycle = async (token: string, body: Record<string, unknown>) => {
  const response = getSelectedAuthBackend() === 'clerk' ? await fetchBetaApi('/api/cloud-cycles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) : await fetch('/api/cloud-cycles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!response.ok) return { success: false, error: (await response.json().catch(() => ({}))).error || 'Unable to save cloud cycle' };
  return { success: true };
};

/** Builds the API request body for a cloud cycle save or update. */
const buildCloudCycleRequest = ({ cycleId, params, metadata, workflowMetadata }: { cycleId: string; params: SaveCloudCycleParams; metadata: CloudCycleMetadata; workflowMetadata?: CycleMetadata }) => ({
  id: cycleId,
  userId: params.userId,
  label: params.label,
  cycleDate: params.cycleDate,
  payloadJson: JSON.stringify(params.payload),
  ...(params.existingId ? { updateOnly: true } : {}),
  metadata: { ...metadata, ...(params.workspaceId ? { workspaceId: params.workspaceId } : {}), ...(workflowMetadata ? { workflowMetadata } : {}) },
});

/** Returns a Clerk session marker or the current Firebase token. */
const getCloudSaveToken = async (): Promise<string | null> => {
  if (getSelectedAuthBackend() === 'clerk') return 'clerk-session';
  return firebaseAuthBackend.getToken();
};

type LegacyCloudCyclesValue = string | Record<string, unknown> | undefined;

type LegacyUserSettingsDocument = {
  cloudCycles?: LegacyCloudCyclesValue;
};

/** Returns a stable no-op unsubscribe callback when the Firestore subscription cannot be created. */
function noopUnsubscribe(): void {
  return undefined;
}

/**
 * Computes a simple hash of the cycle payload for change detection
 * Uses a simple string hash rather than cryptographic hashing
 */
const computePayloadHash = (payload: CloudCyclePayload): string => {
  const jsonStr = JSON.stringify(payload);
  let hash = 0;
  for (let i = 0; i < jsonStr.length; i++) {
    const char = jsonStr.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0; // Force the rolling hash back into a signed 32-bit integer.
  }
  return Math.abs(hash).toString(36).substring(0, 12);
};

/** Returns true when the value is a plain object record rather than an array or primitive. */
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

/** Accepts a parsed value as a Winter, enveloped Severe/Custom, or bare Severe/Custom payload. */
const readCloudCyclePayloadValue = (value: unknown): CloudCyclePayload | null => {
  if (isWinterWorkspaceSave(value)) return value;
  if (isWorkspaceSaveEnvelope(value) && validateForecastData(value.forecast)) return value;
  return validateForecastData(value) ? (value as GFCForecastSaveData) : null;
};

/** Reads a stored cloud payload from either a JSON string or already-parsed object value. */
export const parseCloudCyclePayload = (value: unknown): CloudCyclePayload | null => {
  if (typeof value !== 'string') return readCloudCyclePayloadValue(value);
  try {
    return readCloudCyclePayloadValue(JSON.parse(value) as unknown);
  } catch {
    return null;
  }
};

/** Returns the shared Firestore collection reference for hosted cloud-cycle documents. */
const getCloudCyclesCollectionRef = () => {
  if (!db) {
    throw new Error('Firestore is not initialized');
  }

  return collection(db, CLOUD_CYCLES_COLLECTION);
};

/** Returns the Firestore document reference for a specific cloud cycle. */
const getCloudCycleDocRef = ({ cycleId }: CycleIdParams) => doc(getCloudCyclesCollectionRef(), cycleId);

/** Returns the Firestore document reference for a specific cloud cycle payload. */
const getCloudCyclePayloadDocRef = ({ cycleId }: CycleIdParams) =>
  doc(collection(getCloudCyclesCollectionRef(), cycleId, PAYLOAD_SUBCOLLECTION), PAYLOAD_DOC_ID);

/** Reads the latest Firestore snapshot for one cloud cycle document. */
// The read rule checks the stored owner, so Firestore denies (not "absent") a missing document.
const getCloudCycleDocSnapshot = async ({ cycleId }: CycleIdParams) => {
  try {
    return await getDoc(getCloudCycleDocRef({ cycleId }));
  } catch (error) {
    if ((error as { code?: string }).code === 'permission-denied') return null;
    throw error;
  }
};

/** Returns the legacy user-settings document where pre-Phase 4 cloud cycles were stored. */
const getLegacyUserSettingsRef = ({ userId }: UserIdParams) => {
  if (!db) {
    throw new Error('Firestore is not initialized');
  }

  return doc(db, LEGACY_USER_SETTINGS_COLLECTION, userId);
};

/** Reads a timestamp-like string while falling back to a safe ISO date when missing. */
const readTimestampString = (value: unknown, fallback = new Date(0).toISOString()): string =>
  typeof value === 'string' && value ? value : fallback;

/** Reads a required non-empty string from a stored metadata field. */
const readRequiredText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value : null;

/** Reads a stored number field, defaulting missing values to zero. */
const readStoredCount = (value: unknown): number => (typeof value === 'number' ? value : 0);

/** Returns the serialized cloud payload plus its UTF-8 byte length for storage-safe writes. */
export const createCloudCyclePayloadStorage = (payload: CloudCyclePayload): CloudCyclePayloadDocument => {
  const payloadJson = JSON.stringify(payload);
  return {
    payloadJson,
    payloadBytes: new TextEncoder().encode(payloadJson).length,
  };
};

/** Normalizes stored cloud-cycle metadata into the current metadata contract. */
const normalizeStoredMetadata = ({
  cycleId,
  rawMetadata,
  fallbackUserId,
}: NormalizeMetadataParams): CloudCycleMetadata | null => {
  if (!rawMetadata) {
    return null;
  }

  const label = readRequiredText(rawMetadata.label);
  const cycleDate = readRequiredText(rawMetadata.cycleDate);

  if (!label || !cycleDate) {
    return null;
  }

  // Missing metadata predates workspace ownership and belongs to Severe. An
  // explicit but unknown owner must stay hidden instead of being relabeled.
  const workspaceId = rawMetadata.workspaceId === undefined || rawMetadata.workspaceId === null
    ? DEFAULT_FORECAST_WORKSPACE
    : resolveStoredWorkspaceId(rawMetadata.workspaceId);
  if (!workspaceId) return null;

  return {
    id: readRequiredText(rawMetadata.id) ?? cycleId,
    userId: readRequiredText(rawMetadata.userId) ?? fallbackUserId,
    workspaceId,
    label,
    cycleDate,
    createdAt: readTimestampString(rawMetadata.createdAt),
    updatedAt: readTimestampString(rawMetadata.updatedAt, readTimestampString(rawMetadata.createdAt)),
    forecastDays: readStoredCount(rawMetadata.forecastDays),
    totalOutlooks: readStoredCount(rawMetadata.totalOutlooks),
    totalFeatures: readStoredCount(rawMetadata.totalFeatures),
    isReadOnly: Boolean(rawMetadata.isReadOnly),
    payloadHash: readRequiredText(rawMetadata.payloadHash) ?? undefined,
  };
};

/** Normalizes one raw Firestore or legacy cloud-cycle record into the app's runtime shape. */
const normalizeCloudCycleRecord = ({
  cycleId,
  rawRecord,
  fallbackUserId,
  payload: subcollectionPayload,
}: NormalizeCloudCycleRecordParams): CloudCycle | null => {
  if (!isPlainObject(rawRecord)) {
    return null;
  }

  const metadataSource = isPlainObject(rawRecord.metadata) ? (rawRecord.metadata as Record<string, unknown>) : rawRecord;
  const payload = subcollectionPayload ?? parseCloudCyclePayload(rawRecord.payloadJson ?? rawRecord.payload);

  const metadata = normalizeStoredMetadata({ cycleId, rawMetadata: metadataSource, fallbackUserId });
  if (!metadata || !payload) {
    return null;
  }

  // Keep the Firestore contract strict on the client too: invalid nested
  // metadata is ignored rather than trusted as workflow state.
  const rawWorkflowMetadata = rawRecord.workflowMetadata ?? metadataSource.workflowMetadata;
  const workflowMetadata = isValidWorkflowMetadata(rawWorkflowMetadata) &&
    rawWorkflowMetadata.cycleDate === metadata.cycleDate
    ? rawWorkflowMetadata
    : undefined;

  return {
    ...metadata,
    payload,
    ...(workflowMetadata ? { workflowMetadata } : {}),
  };
};

/** Normalizes one raw Firestore cloud-cycle document into list-safe metadata without parsing the payload. */
const normalizeCloudCycleMetadataRecord = ({
  cycleId,
  rawRecord,
  fallbackUserId,
}: NormalizeCloudCycleMetadataRecordParams): CloudCycleMetadata | null => {
  if (!isPlainObject(rawRecord)) {
    return null;
  }

  const metadataSource = isPlainObject(rawRecord.metadata) ? (rawRecord.metadata as Record<string, unknown>) : rawRecord;
  return normalizeStoredMetadata({ cycleId, rawMetadata: metadataSource, fallbackUserId });
};

/** Keeps workflow metadata only when it belongs to the same cycle date. */
const getCompatibleWorkflowMetadata = (workflowMetadata: unknown, cycleDate: string): CycleMetadata | undefined => {
  if (!isPlainObject(workflowMetadata)) return undefined;
  if (workflowMetadata.cycleDate !== cycleDate) return undefined;
  if (!isValidWorkflowMetadata(workflowMetadata)) return undefined;

  const bounded = boundWorkflowMetadataForPersistence(workflowMetadata);
  return isValidWorkflowMetadata(bounded) ? bounded : undefined;
};

/** Extracts compatible workflow metadata from a raw Firestore cycle document. */
const readStoredWorkflowMetadata = (rawRecord: Record<string, unknown>, cycleDate: string): CycleMetadata | undefined => {
  const metadataSource = isPlainObject(rawRecord.metadata) ? rawRecord.metadata : rawRecord;
  const rawWorkflowMetadata = rawRecord.workflowMetadata ?? metadataSource.workflowMetadata;
  return getCompatibleWorkflowMetadata(rawWorkflowMetadata, cycleDate);
};

/** Extracts a stored non-negative integer payload byte count from a raw Firestore cycle document. */
const readStoredPayloadBytes = (rawRecord: Record<string, unknown>): number => {
  const metadataSource = isPlainObject(rawRecord.metadata) ? rawRecord.metadata : rawRecord;
  const rawBytes = rawRecord.payloadBytes ?? metadataSource.payloadBytes;
  return typeof rawBytes === 'number' && Number.isInteger(rawBytes) && rawBytes >= 0 ? rawBytes : 0;
};

/** Accepts hashes produced by computePayloadHash while rejecting legacy garbage. */
const isValidPayloadHash = (value: unknown): value is string =>
  typeof value === 'string' && Boolean(value.trim());

const resolveRenamePayloadMetadata = async (cycleId: string, existing: CloudCycleDocument) => {
  if (existing.payloadBytes > 0 && isValidPayloadHash(existing.payloadHash)) {
    return { payloadBytes: existing.payloadBytes, payloadHash: existing.payloadHash };
  }
  const payload = await readCloudCyclePayload({ cycleId });
  if (!payload) {
    return {
      payloadBytes: existing.payloadBytes,
      ...(isValidPayloadHash(existing.payloadHash) ? { payloadHash: existing.payloadHash } : {}),
    };
  }
  const payloadStorage = createCloudCyclePayloadStorage(payload);
  return { payloadBytes: payloadStorage.payloadBytes, payloadHash: computePayloadHash(payload) };
};

/** Strips the saved payload from a cloud cycle so library APIs can expose metadata-only objects. */
const toCloudCycleMetadata = ({ payload: _payload, workflowMetadata: _wm, ...cycleMetadata }: CloudCycle): CloudCycleMetadata => cycleMetadata;

/** Sorts cloud-cycle metadata from newest to oldest update time. */
const sortCloudCycleMetadata = (cycles: CloudCycleMetadata[]): CloudCycleMetadata[] =>
  [...cycles].sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime());

/** Creates a collision-resistant id for new hosted cloud cycles. */
const createCloudCycleId = ({ userId, cycleDate }: CreateCycleIdParams): string =>
  `${userId}-${cycleDate}-${uuidv4()}`;

/** Converts a Firestore query snapshot into normalized cloud-cycle records, including payload validation. */
const readCloudCyclesFromQuery = ({ snapshot, fallbackUserId }: ReadCloudCyclesFromQueryParams): CloudCycle[] =>
  snapshot.docs
    .map((cycleDoc) => normalizeCloudCycleRecord({ cycleId: cycleDoc.id, rawRecord: cycleDoc.data(), fallbackUserId }))
    .filter((cycle): cycle is CloudCycle => Boolean(cycle));

/** Converts a Firestore query snapshot into normalized cloud-cycle metadata without parsing payload JSON. */
const readCloudCycleMetadataFromQuery = ({ snapshot, fallbackUserId }: ReadCloudCyclesFromQueryParams): CloudCycleMetadata[] =>
  snapshot.docs
    .map((cycleDoc) =>
      normalizeCloudCycleMetadataRecord({ cycleId: cycleDoc.id, rawRecord: cycleDoc.data(), fallbackUserId })
    )
    .filter((cycle): cycle is CloudCycleMetadata => Boolean(cycle));

/** Reads the raw legacy cycle map, which older clients stored as an object or a JSON string. */
const readLegacyStore = async ({ userId }: UserIdParams): Promise<Record<string, unknown> | null> => {
  const snapshot = await getDoc(getLegacyUserSettingsRef({ userId }));
  const rawValue = (snapshot.data() as LegacyUserSettingsDocument | undefined)?.cloudCycles;
  if (typeof rawValue !== 'string') return isPlainObject(rawValue) ? rawValue : null;
  try {
    const parsed = JSON.parse(rawValue) as unknown;
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const hasLegacyEntry = (store: Record<string, unknown> | null, cycleId: string): boolean =>
  Boolean(store) && Object.prototype.hasOwnProperty.call(store, cycleId);

/** Reads older cloud-cycle data from the legacy user-settings document if present. */
const readLegacyCloudCycles = async ({ userId }: UserIdParams): Promise<CloudCycle[]> => {
  try {
    const rawStore = await readLegacyStore({ userId });
    return Object.entries(rawStore ?? {})
      .map(([cycleId, rawRecord]) => normalizeCloudCycleRecord({ cycleId, rawRecord, fallbackUserId: userId }))
      .filter((cycle): cycle is CloudCycle => Boolean(cycle));
  } catch (error) {
    console.error('Error reading legacy cloud cycles:', error);
    return [];
  }
};

/** Reads all cloud cycles for a user, retaining legacy records without mutating them. */
const readCloudCyclesForUser = async ({ userId }: UserIdParams): Promise<CloudCycle[]> => {
  const snapshot = await getDocs(query(getCloudCyclesCollectionRef(), where('userId', '==', userId)));
  const cycles = readCloudCyclesFromQuery({ snapshot, fallbackUserId: userId });

  if (cycles.length > 0) {
    return cycles.sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime());
  }

  const legacyCycles = await readLegacyCloudCycles({ userId });
  return legacyCycles.sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime());
};

/** Reads one cloud-cycle payload from the subcollection, or null when absent or invalid. */
const readCloudCyclePayload = async ({ cycleId }: CycleIdParams): Promise<CloudCyclePayload | null> => {
  const payloadSnapshot = await getDoc(getCloudCyclePayloadDocRef({ cycleId }));
  if (!payloadSnapshot.exists()) {
    return null;
  }

  return parseCloudCyclePayload(payloadSnapshot.data().payloadJson);
};

/** Fetches one cloud cycle by id, including legacy fallback and migration support. */
const fetchCloudCycleById = async ({ userId, cycleId }: UserCycleLookupParams): Promise<CloudCycle | null> => {
  const docSnapshot = await getCloudCycleDocSnapshot({ cycleId });
  if (docSnapshot?.exists()) {
    const payload = await readCloudCyclePayload({ cycleId });
    const cycle = normalizeCloudCycleRecord({
      cycleId: docSnapshot.id,
      rawRecord: docSnapshot.data(),
      fallbackUserId: userId,
      payload: payload ?? undefined,
    });
    if (cycle && cycle.userId === userId) {
      return cycle;
    }
  }

  const legacyCycles = await readLegacyCloudCycles({ userId });
  const legacyMatch = legacyCycles.find((cycle) => cycle.id === cycleId) ?? null;
  return legacyMatch;
};

/** Returns existing cloud-cycle metadata only when the parent document belongs to the current signed-in user. */
const getOwnedCloudCycleMetadata = async ({ userId, cycleId }: UserCycleLookupParams): Promise<CloudCycleDocument | null> => {
  const existingSnapshot = await getCloudCycleDocSnapshot({ cycleId });
  if (!existingSnapshot?.exists()) {
    return null;
  }

  const rawRecord = existingSnapshot.data();
  if (!isPlainObject(rawRecord)) {
    return null;
  }

  const metadata = normalizeCloudCycleMetadataRecord({
    cycleId,
    rawRecord,
    fallbackUserId: userId,
  });
  if (!metadata || metadata.userId !== userId) {
    return null;
  }

  const workflowMetadata = readStoredWorkflowMetadata(rawRecord, metadata.cycleDate);

  return {
    ...metadata,
    payloadBytes: readStoredPayloadBytes(rawRecord),
    ...(workflowMetadata ? { workflowMetadata } : {}),
  };
};

/**
 * Saves a new cloud cycle or updates an existing one
 */
const buildCloudCycleSaveContext = async (params: SaveCloudCycleParams) => {
  const cycleId = params.existingId || createCloudCycleId({ userId: params.userId, cycleDate: params.cycleDate });
  if (getSelectedAuthBackend() === 'clerk') return buildBetaCloudCycleSaveContext(params, cycleId);
  return buildFirestoreCloudCycleSaveContext(params, cycleId);
};

const buildBetaCloudCycleSaveContext = (params: SaveCloudCycleParams, cycleId: string) => {
  const now = new Date().toISOString();
  const metadata: CloudCycleMetadata = {
    id: cycleId, userId: params.userId, label: params.label, cycleDate: params.cycleDate,
    createdAt: now, updatedAt: now, forecastDays: params.stats.forecastDays,
    totalOutlooks: params.stats.totalOutlooks, totalFeatures: params.stats.totalFeatures,
    isReadOnly: params.isReadOnly ?? false, payloadHash: computePayloadHash(params.payload),
    workspaceId: params.workspaceId ?? DEFAULT_FORECAST_WORKSPACE,
  };
  return { cycleId, metadata, workflowMetadata: getCompatibleWorkflowMetadata(params.workflowMetadata, params.cycleDate) };
};

type ExistingBetaCycleMetadata = { createdAt: unknown };

const readOwnedBetaCycleMetadata = (cycle: unknown, userId: string): ExistingBetaCycleMetadata | { error: 'Cloud cycle not found' } => {
  if (!isPlainObject(cycle)) return { error: 'Cloud cycle not found' as const };
  const metadata = isPlainObject(cycle.metadata) ? cycle.metadata : cycle;
  if ((cycle.userId ?? metadata.userId) !== userId) return { error: 'Cloud cycle not found' as const };
  return { createdAt: metadata.createdAt };
};

const buildFirestoreCloudCycleSaveContext = async (params: SaveCloudCycleParams, cycleId: string) => {
  const existingCycle = params.existingId ? await getOwnedCloudCycleMetadata({ userId: params.userId, cycleId: params.existingId }) : null;
  if (params.existingId && !existingCycle) return { error: 'Cloud cycle not found' as const };
  const now = new Date().toISOString();
  const metadata: CloudCycleMetadata = {
    id: cycleId, userId: params.userId, label: params.label, cycleDate: params.cycleDate,
    createdAt: existingCycle?.createdAt ?? now, updatedAt: now,
    forecastDays: params.stats.forecastDays, totalOutlooks: params.stats.totalOutlooks,
    totalFeatures: params.stats.totalFeatures, isReadOnly: params.isReadOnly ?? false,
    payloadHash: computePayloadHash(params.payload),
    workspaceId: params.workspaceId ?? DEFAULT_FORECAST_WORKSPACE,
  };
  return { cycleId, metadata, workflowMetadata: getCompatibleWorkflowMetadata(params.workflowMetadata, params.cycleDate) };
};

/** Performs the authenticated cloud cycle save and converts failures to results. */
const saveCloudCycleInternal = async (params: SaveCloudCycleParams): Promise<CloudOperationResult<string>> => {
  try {
    const context = await buildCloudCycleSaveContext(params);
    if ('error' in context) return { success: false, error: context.error };
    const token = await getCloudSaveToken();
    if (!token) return { success: false, error: 'Authentication required' };
    const result = await postCloudCycle(token, buildCloudCycleRequest({ cycleId: context.cycleId, params, metadata: context.metadata, workflowMetadata: context.workflowMetadata }));
    if (!result.success) return result;
    return { success: true, data: context.cycleId };
  } catch (error) {
    console.error('Error saving cloud cycle:', error);
    return {
      success: false,
      error: `Failed to save cloud cycle: ${error instanceof Error ? error.message : 'Unknown error'}`,
    };
  }
};

/** Saves a cloud cycle through the shared cloud persistence flow. */
export const saveCloudCycle = (params: SaveCloudCycleParams): Promise<CloudOperationResult<string>> =>
  saveCloudCycleInternal(params);

/** Loads a specific cloud cycle for the requested user. */
export const loadCloudCycle = async (
  params: UserCycleLookupParams
): Promise<CloudOperationResult<CloudCycle>> => {
  try {
    if (getSelectedAuthBackend() === 'clerk') return await loadBetaCloudCycle(params);
    const record = await fetchCloudCycleById(params);

    if (!record) {
      return {
        success: false,
        error: 'Cloud cycle not found',
      };
    }

    return {
      success: true,
      data: record,
    };
  } catch (error) {
    console.error('Error loading cloud cycle:', error);
    return {
      success: false,
      error: `Failed to load cloud cycle: ${error instanceof Error ? error.message : 'Unknown error'}`,
    };
  }
};

const loadBetaCloudCycle = async (params: UserCycleLookupParams): Promise<CloudOperationResult<CloudCycle>> => {
  const response = await fetchBetaApi(`/api/cloud-cycles/${encodeURIComponent(params.cycleId)}`);
  const body = await response.json().catch(() => ({}));
  const ownedCycle = readOwnedBetaCycleMetadata(body?.cycle, params.userId);
  if (!response.ok || 'error' in ownedCycle) return { success: false, error: body?.error || 'Cloud cycle not found' };
  const validatedPayload = parseCloudCyclePayload(body.cycle.payload);
  const cycle = normalizeCloudCycleRecord({ cycleId: params.cycleId, rawRecord: body.cycle, fallbackUserId: params.userId, payload: validatedPayload ?? undefined });
  return cycle ? { success: true, data: cycle } : { success: false, error: 'Cloud cycle data is invalid.' };
};

/** Deletes a cloud cycle only when it belongs to the requested user. */
export const deleteCloudCycle = async (
  params: UserCycleLookupParams
): Promise<CloudOperationResult> => {
  try {
    if (getSelectedAuthBackend() === 'clerk') return await deleteBetaCloudCycle(params);
    return await deleteFirestoreCloudCycle(params);
  } catch (error) {
    console.error('Error deleting cloud cycle:', error);
    return {
      success: false,
      error: `Failed to delete cloud cycle: ${error instanceof Error ? error.message : 'Unknown error'}`,
    };
  }
};

/**
 * Deletes the hosted copy and any legacy copy. Security rules only let a client
 * remove the whole legacy field, so one of several legacy copies cannot go.
 */
const deleteFirestoreCloudCycle = async (params: UserCycleLookupParams): Promise<CloudOperationResult> => {
  const hosted = await getOwnedCloudCycleMetadata(params);
  const legacyStore = await readLegacyStore(params);
  const isLegacy = hasLegacyEntry(legacyStore, params.cycleId);
  if (!hosted && !isLegacy) return { success: false, error: 'Cloud cycle not found' };

  // Check this first so a refused delete leaves every copy in place. Only entries
  // the library lists count as other copies; unlisted entries are still refused
  // because the whole field must go, and that would remove them unseen.
  if (isLegacy) {
    const otherKeys = Object.keys(legacyStore ?? {}).filter((key) => key !== params.cycleId);
    const listedOthers = otherKeys.filter((key) => normalizeCloudCycleRecord({
      cycleId: key,
      rawRecord: legacyStore?.[key],
      fallbackUserId: params.userId,
    }));
    if (listedOthers.length > 0) return { success: false, error: LEGACY_DELETE_BLOCKED };
    if (otherKeys.length > 0) return { success: false, error: LEGACY_DELETE_HIDDEN_BLOCKED };
  }

  // Clear the legacy copy first: deleting the hosted parent fires a snapshot, and
  // the legacy read that snapshot triggers must not still list this cycle.
  if (isLegacy) await updateDoc(getLegacyUserSettingsRef(params), { cloudCycles: deleteField() });

  if (hosted) {
    await deleteDoc(getCloudCyclePayloadDocRef({ cycleId: params.cycleId }));
    await deleteDoc(getCloudCycleDocRef({ cycleId: params.cycleId }));
  }
  return { success: true };
};

const deleteBetaCloudCycle = async (params: UserCycleLookupParams): Promise<CloudOperationResult> => {
  const response = await fetchBetaApi(`/api/cloud-cycles/${encodeURIComponent(params.cycleId)}`, { method: 'DELETE' });
  if (response.ok || response.status === 404) return { success: true };
  const body = await response.json().catch(() => ({}));
  return { success: false, error: body?.error || 'Unable to delete cloud cycle.' };
};

/** Renames a cloud cycle only when it belongs to the requested user. */
export const renameCloudCycle = async (
  params: RenameCloudCycleParams
): Promise<CloudOperationResult> => {
  try {
    if (getSelectedAuthBackend() === 'clerk') return await renameBetaCloudCycle(params);
    return await renameFirestoreCloudCycle(params);
  } catch (error) {
    console.error('Error renaming cloud cycle:', error);
    return {
      success: false,
      error: `Failed to rename cloud cycle: ${error instanceof Error ? error.message : 'Unknown error'}`,
    };
  }
};

const renameBetaCloudCycle = async (params: RenameCloudCycleParams): Promise<CloudOperationResult> => {
  const response = await fetchBetaApi(`/api/cloud-cycles/${encodeURIComponent(params.cycleId)}`, {
    method: 'PATCH', body: JSON.stringify({ label: params.newLabel }),
  });
  if (response.ok) return { success: true };
  const body = await response.json().catch(() => ({}));
  return { success: false, error: body?.error || 'Cloud cycle not found' };
};

const renameFirestoreCloudCycle = async (params: RenameCloudCycleParams): Promise<CloudOperationResult> => {
  const existing = await getOwnedCloudCycleMetadata(params);
  if (!existing) {
    const legacyStore = await readLegacyStore(params);
    const isLegacy = hasLegacyEntry(legacyStore, params.cycleId);
    return { success: false, error: isLegacy ? LEGACY_RENAME_BLOCKED : 'Cloud cycle not found' };
  }
  const nextDocument = await createRenamedCloudCycleDocument(params, existing);
  await setDoc(getCloudCycleDocRef({ cycleId: params.cycleId }), nextDocument);
  return { success: true };
};

const createRenamedCloudCycleDocument = async (
  params: RenameCloudCycleParams,
  existing: CloudCycleDocument
): Promise<CloudCycleDocument> => {
  const { workflowMetadata, payloadHash, ...baseMetadata } = existing;
  const payloadMetadata = await resolveRenamePayloadMetadata(params.cycleId, { ...baseMetadata, payloadHash });
  const validWorkflowMetadata = getCompatibleWorkflowMetadata(workflowMetadata, baseMetadata.cycleDate);
  return {
    ...baseMetadata,
    label: params.newLabel,
    updatedAt: new Date().toISOString(),
    ...payloadMetadata,
    ...(validWorkflowMetadata ? { workflowMetadata: validWorkflowMetadata } : {}),
  };
};

/** Hosted records win over legacy copies with the same id; legacy records stay visible alongside hosted ones. */
const mergeVisibleCycleMetadata = (
  hosted: CloudCycleMetadata[],
  legacy: CloudCycleMetadata[],
): CloudCycleMetadata[] => [...hosted, ...legacy]
  .filter((cycle, index, cycles) => cycles.findIndex((candidate) => candidate.id === cycle.id) === index);

/**
 * Lists all cloud cycles for a user as metadata-only objects.
 * Payload JSON lives in a dedicated subcollection, so this query transfers
 * metadata only. Legacy documents are handled through the migration fallback.
 */
export async function listCloudCycles(
  { userId }: ListCloudCyclesParams
): Promise<CloudOperationResult<CloudCycleMetadata[]>> {
  try {
    if (getSelectedAuthBackend() === 'clerk') {
      const result = await listBetaCloudCyclePages(userId);
      return result.success && result.data ? { success: true, data: sortCloudCycleMetadata(result.data) } : result;
    }
    const snapshot = await getDocs(query(getCloudCyclesCollectionRef(), where('userId', '==', userId)));
    const metadata = readCloudCycleMetadataFromQuery({ snapshot, fallbackUserId: userId });
    const legacyCycles = await readLegacyCloudCycles({ userId });
    const visibleMetadata = mergeVisibleCycleMetadata(metadata, legacyCycles.map(toCloudCycleMetadata));

    if (visibleMetadata.length > 0) {
      // Read-time migration is intentionally absent: retain legacy records in the list even after hosted records exist.
      return { success: true, data: sortCloudCycleMetadata(visibleMetadata) };
    }

    const cycles = await readCloudCyclesForUser({ userId });

    return { success: true, data: sortCloudCycleMetadata(cycles.map(toCloudCycleMetadata)) };
  } catch (error) {
    console.error('Error listing cloud cycles:', error);
    return {
      success: false,
      error: `Failed to list cloud cycles: ${error instanceof Error ? error.message : 'Unknown error'}`,
    };
  }
}

type BetaCloudCyclePage = { cycles: CloudCycleMetadata[]; nextPage: number | null };
type BetaCloudCyclePageResult = { success: true; data: BetaCloudCyclePage } | { success: false; error: string };

const listBetaCloudCyclePages = async (userId: string): Promise<CloudOperationResult<CloudCycleMetadata[]>> => {
  const cycles: CloudCycleMetadata[] = [];
  let page = 0;
  while (true) {
    const result = await fetchBetaCloudCyclePage(userId, page);
    if (!result.success) return result;
    cycles.push(...result.data.cycles);
    if (result.data.nextPage === null) return { success: true, data: cycles };
    page = result.data.nextPage;
  }
};

const fetchBetaCloudCyclePage = async (userId: string, page: number): Promise<BetaCloudCyclePageResult> => {
  const response = await fetchBetaApi(`/api/cloud-cycles?page=${page}`);
  const body = (await response.json().catch(() => ({}))) ?? {};
  if (!response.ok) return { success: false, error: body.error || 'Unable to list cloud cycles' };
  const cycles = Array.isArray(body?.cycles) ? body.cycles.map((raw: unknown) => normalizeBetaCloudCycle(raw, userId)).filter(isOwnedCycle(userId)) : [];
  return { success: true, data: { cycles, nextPage: readNextCyclePage(body?.nextPage) } };
};

const hasBetaCloudCycleId = (record: Record<string, unknown>): boolean => {
  if (typeof record.id !== 'string') return false;
  return Boolean(record.id);
};

const betaCloudCycleOwnerId = (record: Record<string, unknown>): unknown => {
  if (record.userId !== null && record.userId !== undefined) return record.userId;
  if (!isPlainObject(record.metadata)) return undefined;
  return record.metadata.userId;
};

const normalizeBetaCloudCycle = (raw: unknown, userId: string): CloudCycleMetadata | null => {
  if (!isPlainObject(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!hasBetaCloudCycleId(record)) return null;
  if (betaCloudCycleOwnerId(record) !== userId) return null;
  return normalizeCloudCycleMetadataRecord({ cycleId: record.id as string, rawRecord: record, fallbackUserId: userId });
};

const isOwnedCycle = (userId: string) => (cycle: CloudCycleMetadata | null): cycle is CloudCycleMetadata => Boolean(cycle?.id && cycle.userId === userId);
const readNextCyclePage = (nextPage: unknown): number | null => Number.isSafeInteger(nextPage) ? nextPage as number : null;

const refreshBetaCloudCycles = async (
  params: CloudCycleSubscriptionParams,
  isActive: () => boolean,
  scheduleRetry: () => void
) => {
  try {
    const result = await listCloudCycles({ userId: params.userId });
    applyCloudCycleRefreshResult(result, params, isActive, scheduleRetry);
  } catch (error) {
    reportCloudCycleRefreshError(error, params.onError, isActive, scheduleRetry);
  }
};

const applyCloudCycleRefreshResult = (
  result: CloudOperationResult<CloudCycleMetadata[]>,
  params: CloudCycleSubscriptionParams,
  isActive: () => boolean,
  scheduleRetry: () => void
) => {
  if (!isActive()) return;
  if (result.success && result.data) {
    params.onUpdate(result.data);
    return;
  }
  if (!result.success) applyCloudCycleRefreshFailure(result.error, params.onError, scheduleRetry);
};

const applyCloudCycleRefreshFailure = (
  message: string | undefined,
  onError: CloudCycleSubscriptionParams['onError'],
  scheduleRetry: () => void,
) => {
  if (isBetaSessionInitializing(message)) {
    scheduleRetry();
    return;
  }
  onError?.(new Error(message || 'Unable to refresh cloud cycles.'));
};

const reportCloudCycleRefreshError = (
  error: unknown,
  onError: CloudCycleSubscriptionParams['onError'],
  isActive: () => boolean,
  scheduleRetry: () => void
) => {
  if (!isActive()) return;
  if (isBetaSessionInitializing(error)) scheduleRetry();
  else onError?.(error instanceof Error ? error : new Error('Unable to refresh cloud cycles.'));
};

/**
 * Subscribes to cloud cycles list for real-time updates
 */
export const subscribeToCloudCycles = (
  { userId, onUpdate, onError }: CloudCycleSubscriptionParams
): (() => void) => {
  if (getSelectedAuthBackend() === 'clerk') {
    let active = true;
    let retryTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
    const scheduleRetry = () => {
      if (!active || retryTimer !== undefined) return;
      retryTimer = globalThis.setTimeout(() => { retryTimer = undefined; void refresh(); }, 250);
    };
    const refresh = () => refreshBetaCloudCycles({ userId, onUpdate, onError }, () => active, scheduleRetry);
    refresh().catch(() => undefined);
    const timer = globalThis.setInterval(() => refresh().catch(() => undefined), 15_000);
    return () => { active = false; globalThis.clearInterval(timer); if (retryTimer !== undefined) globalThis.clearTimeout(retryTimer); };
  }
  let active = true;
  let latestSnapshot = 0;
  let legacyRead = false;
  try {
    const cyclesQuery = query(getCloudCyclesCollectionRef(), where('userId', '==', userId));
    const unsubscribe = onSnapshot(
      cyclesQuery,
      (querySnapshot) => {
        const metadata = readCloudCycleMetadataFromQuery({ snapshot: querySnapshot, fallbackUserId: userId });
        // Merge legacy copies on every snapshot, matching listCloudCycles, so they stay listed once hosted cycles exist.
        // A slow legacy read for an earlier snapshot must not overwrite a newer list.
        const sequence = ++latestSnapshot;
        // The first visit must not sit on "Loading" behind the legacy read. Later snapshots wait for a fresh read,
        // because a cached legacy list could bring back a copy deleted since.
        if (!legacyRead && metadata.length > 0) onUpdate(sortCloudCycleMetadata(metadata));
        readLegacyCloudCycles({ userId })
          .then((legacyCycles) => {
            if (!active || sequence !== latestSnapshot) {
              return;
            }
            legacyRead = true;
            onUpdate(sortCloudCycleMetadata(mergeVisibleCycleMetadata(metadata, legacyCycles.map(toCloudCycleMetadata))));
          })
          .catch((error: unknown) => {
            if (!active || sequence !== latestSnapshot) {
              return;
            }
            onError?.(error instanceof Error ? error : new Error('Unable to load legacy cloud cycles.'));
          });
      },
      (error) => {
        console.error('Error subscribing to cloud cycles:', error);
        onError?.(error as Error);
      }
    );

    return () => {
      active = false;
      unsubscribe();
    };
  } catch (error) {
    console.error('Error setting up cloud cycles subscription:', error);
    if (onError && error instanceof Error) onError(error);
    return noopUnsubscribe;
  }
};
