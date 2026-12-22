/**
 * Severe-consumer filter for cloud cycle lists. Winter copies share the cloud store
 * but hold a Winter envelope, so Severe pickers must not offer them.
 */
import type { CloudCycleMetadata } from '../types/cloudCycles';

/** True for Severe, Custom, and untagged legacy cycles: the only copies Severe consumers can load. */
export const isSevereOrCustomCloudCycle = (cycle: Pick<CloudCycleMetadata, 'workspaceId'>): boolean =>
  cycle.workspaceId === undefined || cycle.workspaceId === 'severe' || cycle.workspaceId === 'custom';
