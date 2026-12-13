export const AUDIT_WINDOW_COMMITS = 60;
export const MAX_AUDIT_WINDOWS = 4;

/**
 * Split a first-parent history into consecutive commit groups, oldest first, so each group is audited
 * on its own diff. `lines` are newest-first `<sha>\t<subject>` entries after `baseline`.
 * Returns null when the range needs more groups than one audit run allows.
 */
export const splitAuditWindows = (lines, baseline, {
  size = AUDIT_WINDOW_COMMITS,
  maxWindows = MAX_AUDIT_WINDOWS,
} = {}) => {
  if (lines.length > size * maxWindows) return null;
  const oldestFirst = [...lines].reverse();
  const windows = [];
  let base = baseline;
  for (let start = 0; start < oldestFirst.length; start += size) {
    const group = oldestFirst.slice(start, start + size);
    const head = group.at(-1).split('\t')[0];
    windows.push({ base, head, commits: group.reverse() });
    base = head;
  }
  return windows;
};
