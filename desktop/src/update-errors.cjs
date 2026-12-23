'use strict';

const NO_UPDATE = 'No update is available on this channel yet.';
const NETWORK = 'Check your internet connection and try again.';
const GENERIC = 'Something went wrong while updating. Open Help > Open log folder for details.';

const NETWORK_CODES = new Set(['ENOTFOUND', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN']);

/**
 * Maps an updater error to one plain sentence for the dialog. The raw error (HTTP headers, URLs, stack) belongs in
 * the log only, so this never returns any of it.
 */
const updateErrorMessage = (error) => {
  if (!error || typeof error !== 'object' || !(error instanceof Error || 'message' in error)) return GENERIC;
  const message = String(error.message ?? '');
  // Only a missing channel file means "nothing published". A 404 on the installer download is a real failure.
  const missing = error.statusCode === 404 || /\b404\b|Cannot find channel/.test(message);
  if (missing && /latest[\w-]*\.yml/.test(message)) {
    return NO_UPDATE;
  }
  if (NETWORK_CODES.has(error.code) || /ERR_INTERNET_DISCONNECTED/.test(message)) return NETWORK;
  return GENERIC;
};

module.exports = { updateErrorMessage };
