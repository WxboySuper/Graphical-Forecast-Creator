/**
 * Removes JSONC comments and trailing commas outside string literals.
 * This pass and the trailing-comma pass below share string/escape tracking and must stay in sync.
 * Closing a block comment emits a space so adjacent tokens never merge.
 */
const stripJsonc = (source) => {
  let withoutComments = '';
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (inLineComment) {
      if (char === '\n' || char === '\r') {
        inLineComment = false;
        withoutComments += char;
      }
      continue;
    }
    if (inBlockComment) {
      if (char === '*' && next === '/') {
        inBlockComment = false;
        withoutComments += ' ';
        index += 1;
      }
      continue;
    }
    if (inString) {
      withoutComments += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      withoutComments += char;
    } else if (char === '/' && next === '/') {
      inLineComment = true;
      index += 1;
    } else if (char === '/' && next === '*') {
      inBlockComment = true;
      index += 1;
    } else {
      withoutComments += char;
    }
  }
  if (inBlockComment) throw new SyntaxError('Unterminated block comment in JSONC');
  let result = '';
  inString = false;
  escaped = false;
  for (let index = 0; index < withoutComments.length; index += 1) {
    const char = withoutComments[index];
    if (inString) {
      result += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }
    if (char === ',') {
      let lookahead = index + 1;
      while (lookahead < withoutComments.length && /\s/.test(withoutComments[lookahead])) lookahead += 1;
      if (withoutComments[lookahead] === '}' || withoutComments[lookahead] === ']') continue;
    }
    result += char;
  }
  return result;
};

/** Parse a Wrangler config, dropping the comments and trailing commas JSONC allows. */
export const parseJsonc = (source) => JSON.parse(stripJsonc(source));
