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

/**
 * Give each file that differs across the whole range to the last group that touched it. A file removed
 * and later restored is not in `netFiles`, so no group reports it.
 */
export const assignFilesToWindows = (netFiles, touchedByWindow) => {
  const owners = new Map();
  touchedByWindow.forEach((files, index) => files.forEach((file) => owners.set(file, index)));
  return touchedByWindow.map((_, index) => netFiles.filter((file) => owners.get(file) === index));
};
