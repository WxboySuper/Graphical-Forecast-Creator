// Port of isValidCloudCycle and isValidWorkflowMetadata in firestore.rules (#2284).
// The Worker builds the document it would store in Firestore and checks it against these rules.
import { hasExactKeys, isBoundedText, isIntegerInRange, isPlainObject, isValidWorkflowOutlookVersion } from './firestore-rule-checks.mjs';

const CLOUD_CYCLE_REQUIRED_KEYS = [
  'id', 'userId', 'label', 'cycleDate', 'createdAt', 'updatedAt',
  'forecastDays', 'totalOutlooks', 'totalFeatures', 'isReadOnly', 'payloadBytes',
];
const CLOUD_CYCLE_OPTIONAL_KEYS = ['payloadHash', 'workflowMetadata', 'workspaceId'];
const CLOUD_CYCLE_WORKSPACE_IDS = ['severe', 'mesoscale', 'custom', 'tropical', 'winter'];
const WORKFLOW_METADATA_KEYS = ['id', 'workflowId', 'cycleDate', 'status', 'outlookVersions', 'createdAt', 'updatedAt'];
const WORKFLOW_CYCLE_STATUSES = ['in-progress', 'completed', 'completed-with-omissions'];

// The stored document: client metadata plus the authenticated owner and the payload byte count.
export function isValidCloudCycleDocument(data, userId) {
  return isPlainObject(data.metadata)
    && isValidCloudCycle({ ...data.metadata, userId, payloadBytes: data.bytes }, data.id);
}

function isValidCloudCycle(doc, id) {
  return hasExactKeys(doc, CLOUD_CYCLE_REQUIRED_KEYS, CLOUD_CYCLE_OPTIONAL_KEYS)
    && doc.id === id
    && hasValidCloudCycleText(doc)
    && hasValidCloudCycleCounts(doc)
    && hasValidCloudCycleFlags(doc)
    && hasValidOptionalCloudCycleFields(doc);
}

function hasValidCloudCycleText(doc) {
  return isBoundedText(doc.id, 128) && isBoundedText(doc.userId, 128)
    && isBoundedText(doc.label, 200) && isBoundedText(doc.cycleDate, 32)
    && isBoundedText(doc.createdAt, 64) && isBoundedText(doc.updatedAt, 64);
}

function hasValidCloudCycleCounts(doc) {
  return isIntegerInRange(doc.forecastDays, 0, 8)
    && isIntegerInRange(doc.totalOutlooks, 0, 100000)
    && isIntegerInRange(doc.totalFeatures, 0, 100000);
}

function hasValidCloudCycleFlags(doc) {
  return typeof doc.isReadOnly === 'boolean' && isIntegerInRange(doc.payloadBytes, 0, Infinity);
}

function hasValidOptionalCloudCycleFields(doc) {
  return (!Object.hasOwn(doc, 'payloadHash') || isValidPayloadHash(doc.payloadHash))
    && (!Object.hasOwn(doc, 'workspaceId') || CLOUD_CYCLE_WORKSPACE_IDS.includes(doc.workspaceId))
    && (!Object.hasOwn(doc, 'workflowMetadata') || isValidCloudCycleWorkflowLink(doc));
}

function isValidPayloadHash(hash) {
  return typeof hash === 'string' && [...hash].length <= 128;
}

// The workflow metadata must describe the same forecast day as the cycle itself.
function isValidCloudCycleWorkflowLink(doc) {
  return isValidWorkflowMetadata(doc.workflowMetadata) && doc.workflowMetadata.cycleDate === doc.cycleDate;
}

export function isValidWorkflowMetadata(metadata) {
  return isPlainObject(metadata) && hasExactKeys(metadata, WORKFLOW_METADATA_KEYS)
    && hasValidWorkflowMetadataText(metadata)
    && WORKFLOW_CYCLE_STATUSES.includes(metadata.status)
    && hasValidWorkflowOutlooks(metadata.outlookVersions);
}

function hasValidWorkflowMetadataText(metadata) {
  return isBoundedText(metadata.id, 128) && isBoundedText(metadata.workflowId, 128)
    && isBoundedText(metadata.cycleDate, 32)
    && isBoundedText(metadata.createdAt, 64) && isBoundedText(metadata.updatedAt, 64);
}

function hasValidWorkflowOutlooks(outlookVersions) {
  return Array.isArray(outlookVersions) && outlookVersions.length <= 32
    && outlookVersions.every(isValidWorkflowOutlookVersion);
}
