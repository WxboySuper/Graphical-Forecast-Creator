const TAG_PATTERN_SOURCE = '<\\/?[A-Za-z](?:[^>"\']|"[^"]*"|\'[^\']*\')*>';
const COMMENT_PATTERN_SOURCE = '<!--(?:>|->|[\\s\\S]*?(?:--!?>|$))';
const DECLARATION_PATTERN_SOURCE = '(?:[^>"\']|"[^"]*"|\'[^\']*\')*>';
const START_TAG_NAME = /^<([A-Za-z][^\s/>]*)/;
const TAG_PREFIX = /^<\/?[A-Za-z]/;
const RAW_TEXT_TAG = /^<(script|style|textarea|title|noscript|iframe|xmp|noembed|noframes|plaintext)\b/i;
const RAW_TEXT_END_PATTERN_SOURCE = '</(script|style|textarea|title|noscript|iframe|xmp|noembed|noframes)(?=[\\s/>])(?:[^>"\']|"[^"]*"|\'[^\']*\')*>';

const rawTextEnd = (html, name, from, pattern) => {
  pattern.lastIndex = from;
  let match = pattern.exec(html);
  while (match && match[1].toLowerCase() !== name) match = pattern.exec(html);
  return match;
};

const cdataEnd = (html, start) => {
  const end = html.indexOf(']]>', start + 9);
  return end < 0 ? html.length : end + 3;
};

const declarationEnd = (html, start, pattern) => {
  if (html.startsWith('<![CDATA[', start)) return cdataEnd(html, start);
  pattern.lastIndex = start + 2;
  return pattern.exec(html) ? pattern.lastIndex : html.length;
};

const commentEndAt = (html, start, pattern) => {
  pattern.lastIndex = start;
  const match = pattern.exec(html);
  return match ? pattern.lastIndex : null;
};

const tagAt = (html, start, pattern) => {
  pattern.lastIndex = start;
  return pattern.exec(html);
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
    visible: (name ? tag.slice(0, name.length + 1) : '') + rawText.titleText,
    startTags: name ? [{ tag, name }] : [],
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
    return { visible: precedingText, startTags: [], cursor: declarationEnd(html, tagStart, patterns.declarationPattern), done: false };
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
  const declarationPattern = new RegExp(DECLARATION_PATTERN_SOURCE, 'y');
  const rawTextEndPattern = new RegExp(RAW_TEXT_END_PATTERN_SOURCE, 'ig');
  const patterns = { tagPattern, commentPattern, declarationPattern, rawTextEndPattern };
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
