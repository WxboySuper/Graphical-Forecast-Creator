/** Parse a Wrangler config, dropping the comments and trailing commas JSONC allows. */
export const parseJsonc = (source) => JSON.parse(source
  .replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1')
  .replace(/,\s*([}\]])/g, '$1'));
