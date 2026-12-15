import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Resolves a flat stable tag prefix to the highest matching padded SemVer tag. */
export function resolveStableWorkerTag(prefix, tags) {
  let pattern;
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (/^v[0-9]+$/.test(prefix)) {
    pattern = new RegExp(`^${escapedPrefix}\\.[0-9]+\\.[0-9]+$`);
  } else if (/^v[0-9]+\.[0-9]+$/.test(prefix)) {
    pattern = new RegExp(`^${escapedPrefix}\\.[0-9]+$`);
  } else {
    throw new Error(`Unsupported stable tag prefix: ${prefix}`);
  }

  return tags.filter((tag) => pattern.test(tag)).sort((left, right) => left.localeCompare(right, undefined, { numeric: true })).at(-1) ?? '';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const prefix = process.argv[2];
  if (!prefix) throw new Error('Usage: node scripts/resolve-stable-worker-tag.mjs <vN|vN.N>');
  process.stdout.write(`${resolveStableWorkerTag(prefix, readFileSync(0, 'utf8').split(/\r?\n/).filter(Boolean))}\n`);
}
