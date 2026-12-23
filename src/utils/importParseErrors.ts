/**
 * Plain-language import failures. Parser errors such as "Unexpected end of JSON
 * input" or JSZip's "end of central directory" are useful to developers but
 * mean nothing to a user, so the raw error is logged and only these messages
 * reach the toast or the transfer dialog.
 */

export const INVALID_JSON_IMPORT_MESSAGE =
  'This file is not valid JSON. It may be empty, cut off, or edited by hand.';
export const INVALID_PACKAGE_IMPORT_MESSAGE = 'File is not a valid GFC package.';
export const INVALID_KMZ_IMPORT_MESSAGE =
  'This .kmz file is not a valid archive. Re-export it or try a different file.';

/** An import failure whose message is already safe to show a user. */
export class ImportReadError extends Error {
  override readonly name = 'ImportReadError';
}

/** Logs the raw parser error for debugging and returns the plain, user-facing failure. */
export const plainImportError = (message: string, cause: unknown): ImportReadError => {
  console.error(`[import] ${message}`, cause);
  return new ImportReadError(message);
};

/** Runs archive expansion or parsing, keeping size-limit messages and hiding everything else. */
export const readPlainly = async <T>(message: string, work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Error && error.message.includes('too large')) throw error;
    throw plainImportError(message, error);
  }
};
