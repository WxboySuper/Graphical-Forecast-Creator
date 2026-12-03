const JSONC_COMMENTS = /("(?:\\.|[^"\\])*")|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g;
const JSONC_TRAILING_COMMAS = /("(?:\\.|[^"\\])*")|,\s*([}\]])/g;

/** Parses JSONC while preserving comment-like text inside JSON strings. */
export const parseJsonc = (source) => JSON.parse(source
  .replace(JSONC_COMMENTS, (match, jsonString) => jsonString ?? match.replace(/[^\r\n]/g, ' '))
  .replace(JSONC_TRAILING_COMMAS, (match, jsonString, closingToken) => jsonString ?? closingToken));
