const TAG_PATTERN_SOURCE = '<\\/?[A-Za-z](?:[^>"\']|"[^"]*"|\'[^\']*\')*>';
const COMMENT_PATTERN_SOURCE = '<!--(?:>|->|[\\s\\S]*?(?:--!?>|$))';
const START_TAG_NAME = /^<([A-Za-z][A-Za-z0-9:-]*)\b/;
const TAG_PREFIX = /^<\/?[A-Za-z]/;
const RAW_TEXT_TAG = /^<(script|style|textarea|title|noscript|iframe|xmp|noembed|noframes|plaintext)\b/i;
const RAW_TEXT_END_PATTERN_SOURCE = '</(script|style|textarea|title|noscript|iframe|xmp|noembed|noframes|plaintext)(?=[\\s/>])(?:[^>"\']|"[^"]*"|\'[^\']*\')*>';

const rawTextEnd = (html, name, from, pattern) => {
  pattern.lastIndex = from;
  let match = pattern.exec(html);
  while (match && match[1].toLowerCase() !== name) match = pattern.exec(html);
  return match;
};

const declarationEnd = (html, start) => {
  if (html.startsWith('<![CDATA[', start)) {
    const end = html.indexOf(']]>', start + 9);
    return end < 0 ? html.length : end + 3;
  }
  let quote = '';
  for (let cursor = start + 2; cursor < html.length; cursor += 1) {
    const character = html[cursor];
    if (quote) {
      if (character === quote) quote = '';
    } else if (character === '"' || character === "'") quote = character;
    else if (character === '>') return cursor + 1;
  }
  return html.length;
};

const commentEndAt = (html, start, commentPattern) => {
  commentPattern.lastIndex = start;
  const match = commentPattern.exec(html);
  return match ? commentPattern.lastIndex : null;
};

const tagAt = (html, start, tagPattern) => {
  tagPattern.lastIndex = start;
  return tagPattern.exec(html);
};

const rawTextAfter = (html, tag, from, rawTextEndPattern) => {
  const name = RAW_TEXT_TAG.exec(tag)?.[1]?.toLowerCase() ?? '';
  if (name === 'plaintext') return { titleText: '', cursor: html.length, unclosed: true };
  const closingTag = name ? rawTextEnd(html, name, from, rawTextEndPattern) : null;
  return {
    titleText: name === 'title' && closingTag ? html.slice(from, closingTag.index) : '',
    cursor: closingTag?.index ?? from,
    unclosed: Boolean(name && !closingTag),
  };
};

const fragmentAt = (html, tagStart, patterns) => {
  const tagMatch = tagAt(html, tagStart, patterns.tagPattern);
  if (!tagMatch) {
    const unclosedTag = TAG_PREFIX.test(html.slice(tagStart, tagStart + 3));
    return { visible: '<', startTags: [], cursor: unclosedTag ? html.length : tagStart + 1, unclosed: unclosedTag };
  }
  const tag = tagMatch[0];
  const name = START_TAG_NAME.exec(tag)?.[1]?.toLowerCase();
  const tagEnd = tagMatch.index + tag.length;
  const rawText = rawTextAfter(html, tag, tagEnd, patterns.rawTextEndPattern);
  return {
    // Keep title text for the product marker while ignoring raw-text content as markup.
    visible: tag + rawText.titleText,
    startTags: name ? [tag] : [],
    cursor: rawText.cursor,
    unclosed: rawText.unclosed,
  };
};

const scanStepAt = (html, cursor, tagStart, patterns) => {
  if (tagStart < 0) return { visible: html.slice(cursor), startTags: [], cursor: html.length, done: true };
  const precedingText = html.slice(cursor, tagStart);
  const commentEnd = commentEndAt(html, tagStart, patterns.commentPattern);
  if (commentEnd !== null) return { visible: precedingText, startTags: [], cursor: commentEnd, done: false };
  if (html.startsWith('<!', tagStart) || html.startsWith('<?', tagStart)) {
    return { visible: precedingText, startTags: [], cursor: declarationEnd(html, tagStart), done: false };
  }
  const fragment = fragmentAt(html, tagStart, patterns);
  return {
    visible: precedingText + fragment.visible,
    startTags: fragment.startTags,
    cursor: fragment.cursor,
    done: fragment.unclosed,
  };
};

/** Scans visible HTML while ignoring comments and markup-like text in raw-text elements. */
export const scanHtmlForHealth = (html) => {
  const tagPattern = new RegExp(TAG_PATTERN_SOURCE, 'gy');
  const commentPattern = new RegExp(COMMENT_PATTERN_SOURCE, 'y');
  const rawTextEndPattern = new RegExp(RAW_TEXT_END_PATTERN_SOURCE, 'ig');
  const patterns = { tagPattern, commentPattern, rawTextEndPattern };
  const startTags = [];
  let visibleHtml = '';
  let cursor = 0;
  while (cursor < html.length) {
    const tagStart = html.indexOf('<', cursor);
    const step = scanStepAt(html, cursor, tagStart, patterns);
    visibleHtml += step.visible;
    startTags.push(...step.startTags);
    cursor = step.cursor;
    if (step.done) break;
  }
  return { visibleHtml, startTags };
};

const declaredLengthExceedsLimit = (headers, maxBytes) => {
  const declaredLength = Number(headers.get('content-length'));
  return Number.isFinite(declaredLength) && declaredLength > maxBytes;
};

const readChunksWithinLimit = async (body, maxBytes) => {
  const reader = body.getReader();
  const chunks = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return { chunks, byteLength };
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
    return null;
  } finally {
    reader.releaseLock();
  }
};

const decodeHtmlChunks = (chunks, byteLength) => {
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
};

/** Reads and decodes a response body only while its byte size stays under the limit. */
export const readHtmlBodyWithinLimit = async (response, maxBytes) => {
  if (declaredLengthExceedsLimit(response.headers, maxBytes)) {
    await response.body?.cancel();
    return null;
  }
  if (!response.body) return null;
  const content = await readChunksWithinLimit(response.body, maxBytes);
  if (!content?.byteLength) return null;
  return decodeHtmlChunks(content.chunks, content.byteLength);
};
