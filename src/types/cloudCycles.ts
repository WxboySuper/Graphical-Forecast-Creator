/**
 * Cloud-cycle domain types.
 *
 * This file defines the shared TypeScript shapes for saved cloud cycles, sync state, and related metadata. Runtime persistence and validation live in cloud-cycle services.
 */
import type { CloudCyclePayload } from '../utils/forecastWorkspaceEnvelope';
import type { CycleMetadata } from './workflow';
import type { ForecastWorkspaceId } from '../config/forecastWorkspaces';

/**
 * Cloud-backed cycle metadata stored in Firestore.
 * The forecast payload is stored separately in the `cloudCycles/{id}/payload` subcollection
 * so library listings never download payload content.
 */
export interface CloudCycleMetadata {
  id: string;
  userId: string;
  /** Product workspace that owns this saved cycle. Legacy records default to Severe. */
  workspaceId?: ForecastWorkspaceId;
  label: string;
  cycleDate: string;
  createdAt: string;
  updatedAt: string;
  forecastDays: number;
  totalOutlooks: number;
  totalFeatures: number;
  /** Indicates whether the user can modify this cycle (false when premium has expired) */
  isReadOnly: boolean;
  /** Content hash to detect remote changes */
  payloadHash?: string;
}

/**
 * Full cloud cycle including both metadata and serialized payload
 */
export interface CloudCycle extends CloudCycleMetadata {
  /** Severe/Custom forecast payloads or a Winter envelope, discriminated on `workspaceId`. */
  payload: CloudCyclePayload;
  /** v2 workflow metadata for the cycle (optional, present for workflow-imported cycles). */
  workflowMetadata?: CycleMetadata;
}

/**
 * Cloud sync state for UI display
 */
export type CloudSyncState = 'idle' | 'saving' | 'saved' | 'error' | 'offline' | 'newer-remote' | 'loading';

/**
 * Cloud cycle context for the currently opened cloud cycle
 */
export interface CloudCycleContext {
  id: string;
  label: string;
  syncState: CloudSyncState;
  lastSyncError?: string;
  newerVersionAvailable?: boolean;
}

/**
 * Response from cloud operations
 */
export interface CloudOperationResult<T = void> {
  success: boolean;
  data?: T;
  error?: string;
}
