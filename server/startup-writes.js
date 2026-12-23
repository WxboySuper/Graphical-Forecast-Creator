'use strict';

const { isWriteFreezeEnabled } = require('./write-freeze');

/**
 * Runs the server's own boot-time Firestore writes. The Admin SDK bypasses
 * Firestore rules and the freeze middleware, so the freeze has to gate these
 * writes directly. While GFC_WRITE_FREEZE is on, a restart performs no write:
 * the capability is re-asserted on the next boot after the freeze ends.
 */
const runStartupWrites = async ({ env = process.env, ensureCapability } = {}) => {
  if (isWriteFreezeEnabled(env)) {
    return { skipped: true, reason: 'write_freeze' };
  }
  return ensureCapability();
};

module.exports = { runStartupWrites };
