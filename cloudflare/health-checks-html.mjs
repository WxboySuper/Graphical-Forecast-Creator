const TAG_PATTERN = /<\/?[A-Za-z](?:[^>"']|"[^"]*"|'[^']*')*>/gy;
const START_TAG_NAME = /^<([A-Za-z][A-Za-z0-9:-]*)\b/;
const RAW_TEXT_TAG = /^<(script|style|textarea|title)\b/i;

const rawTextEnd = (html, name, from) => {
  const closingTag = new RegExp(`</${name}\\s*>`, 'ig');
  closingTag.lastIndex = from;
  return closingTag.exec(html);
};

/** Scans visible HTML while ignoring comments and markup-like text in raw-text elements. */
export const scanHtmlForHealth = (html) => {
  const startTags = [];
  let visibleHtml = '';
  let cursor = 0;
  while (cursor < html.length) {
    const tagStart = html.indexOf('<', cursor);
    if (tagStart < 0) {
      visibleHtml += html.slice(cursor);
      break;
    }
    visibleHtml += html.slice(cursor, tagStart);
    if (html.startsWith('<!--', tagStart)) {
      const commentEnd = html.indexOf('-->', tagStart + 4);
      if (commentEnd < 0) break;
      cursor = commentEnd + 3;
      continue;
    }
    TAG_PATTERN.lastIndex = tagStart;
    const tagMatch = TAG_PATTERN.exec(html);
    if (!tagMatch) {
      visibleHtml += '<';
      cursor = tagStart + 1;
      continue;
    }
    const tag = tagMatch[0];
    const name = START_TAG_NAME.exec(tag)?.[1]?.toLowerCase();
    visibleHtml += tag;
    if (name) startTags.push(tag);
    cursor = TAG_PATTERN.lastIndex;
    const rawTag = RAW_TEXT_TAG.exec(tag)?.[1]?.toLowerCase();
    if (!rawTag) continue;
    const closingTag = rawTextEnd(html, rawTag, cursor);
    if (!closingTag) break;
    if (rawTag === 'title') visibleHtml += html.slice(cursor, closingTag.index);
    cursor = closingTag.index;
  }
  return { visibleHtml, startTags };
};

/** Reads and decodes a response body only while its byte size stays under the limit. */
export const readHtmlBodyWithinLimit = async (response, maxBytes) => {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let byteLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
};
