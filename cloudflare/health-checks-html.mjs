const TAG_PATTERN = /<\/?[A-Za-z](?:[^>"']|"[^"]*"|'[^']*')*>/gy;
const START_TAG_NAME = /^<([A-Za-z][A-Za-z0-9:-]*)\b/;
const RAW_TEXT_TAG = /^<(script|style|textarea|title)\b/i;

const rawTextEnd = (html, name, from) => {
  const closingTag = new RegExp(`</${name}\\s*>`, 'ig');
  closingTag.lastIndex = from;
  return closingTag.exec(html);
};

const commentEndAt = (html, start) => {
  if (!html.startsWith('<!--', start)) return null;
  if (html.startsWith('<!-->', start)) return start + 5;
  if (html.startsWith('<!--->', start)) return start + 6;
  const end = html.indexOf('-->', start + 4);
  return end < 0 ? html.length : end + 3;
};

const tagAt = (html, start) => {
  TAG_PATTERN.lastIndex = start;
  return TAG_PATTERN.exec(html);
};

const rawTextAfter = (html, tag, from) => {
  const name = RAW_TEXT_TAG.exec(tag)?.[1]?.toLowerCase();
  if (!name) return null;
  const closingTag = rawTextEnd(html, name, from);
  return {
    titleText: name === 'title' && closingTag ? html.slice(from, closingTag.index) : '',
    cursor: closingTag?.index ?? html.length,
    unclosed: !closingTag,
  };
};

const fragmentAt = (html, tagStart) => {
  const tagMatch = tagAt(html, tagStart);
  if (!tagMatch) return { visible: '<', startTags: [], cursor: tagStart + 1, unclosed: false };
  const tag = tagMatch[0];
  const name = START_TAG_NAME.exec(tag)?.[1]?.toLowerCase();
  const rawText = rawTextAfter(html, tag, TAG_PATTERN.lastIndex);
  return {
    visible: tag + (rawText?.titleText ?? ''),
    startTags: name ? [tag] : [],
    cursor: rawText?.cursor ?? TAG_PATTERN.lastIndex,
    unclosed: rawText?.unclosed ?? false,
  };
};

const scanStepAt = (html, cursor, tagStart) => {
  if (tagStart < 0) return { visible: html.slice(cursor), startTags: [], cursor: html.length, done: true };
  const precedingText = html.slice(cursor, tagStart);
  const commentEnd = commentEndAt(html, tagStart);
  if (commentEnd !== null) return { visible: precedingText, startTags: [], cursor: commentEnd, done: false };
  const fragment = fragmentAt(html, tagStart);
  return {
    visible: precedingText + fragment.visible,
    startTags: fragment.startTags,
    cursor: fragment.cursor,
    done: fragment.unclosed,
  };
};

/** Scans visible HTML while ignoring comments and markup-like text in raw-text elements. */
export const scanHtmlForHealth = (html) => {
  const startTags = [];
  let visibleHtml = '';
  let cursor = 0;
  while (cursor < html.length) {
    const tagStart = html.indexOf('<', cursor);
    const step = scanStepAt(html, cursor, tagStart);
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
  while (true) {
    const { done, value } = await reader.read();
    if (done) return { chunks, byteLength };
    byteLength += value.byteLength;
    if (byteLength > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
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
  if (!response.body) return '';
  const content = await readChunksWithinLimit(response.body, maxBytes);
  if (!content) return null;
  return decodeHtmlChunks(content.chunks, content.byteLength);
};
