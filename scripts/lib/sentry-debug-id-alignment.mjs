/**
 * Validates that emitted JS bundles and companion source maps share the same debug ID
 * before Sentry publication. Catches the mismatch produced when uploads use temporary
 * stamped copies while deploy artifacts were left unstamped.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const SPEC_DEBUG_ID = /\/\/# debugId=([a-fA-F0-9-]+)(?![\s\S]*\/\/# debugId=)/m;
const INJECTED_DEBUG_ID = /sentry-dbid-([0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12})/;

/**
 * @param {string} jsSource
 * @returns {string | null}
 */
export const debugIdFromBundleSource = (jsSource) => {
  const spec = jsSource.match(SPEC_DEBUG_ID);
  if (spec) return spec[1];
  const injected = jsSource.match(INJECTED_DEBUG_ID);
  return injected ? injected[1] : null;
};

/**
 * @param {string} mapSource
 * @returns {string | null}
 */
export const debugIdFromMapSource = (mapSource) => {
  try {
    const map = JSON.parse(mapSource);
    const value = map?.debug_id ?? map?.debugId;
    return typeof value === 'string' && value ? value : null;
  } catch {
    return null;
  }
};

/**
 * @param {string} dir
 * @returns {string[]}
 */
const walkJsFiles = (dir) => {
  if (!existsSync(dir)) return [];
  const files = [];
  const walk = (current) => {
    for (const entry of readdirSync(current)) {
      const fullPath = resolve(current, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) walk(fullPath);
      else if (entry.endsWith('.js') && !entry.endsWith('.js.map')) files.push(fullPath);
    }
  };
  walk(dir);
  return files;
};

/**
 * @param {string} buildDir
 * @returns {{ ok: true, checked: number } | { ok: false, problems: string[] }}
 */
export const verifyLocalDebugIdAlignment = (buildDir) => {
  const problems = [];
  let checked = 0;

  for (const jsPath of walkJsFiles(buildDir)) {
    const jsSource = readFileSync(jsPath, 'utf8');
    const mapPath = `${jsPath}.map`;
    if (!existsSync(mapPath)) {
      continue;
    }

    const bundleDebugId = debugIdFromBundleSource(jsSource);
    if (!bundleDebugId) {
      problems.push(`${jsPath}: bundle is missing //# debugId= comment but has a source map`);
      continue;
    }

    const mapDebugId = debugIdFromMapSource(readFileSync(mapPath, 'utf8'));
    if (!mapDebugId) {
      problems.push(`${jsPath}: source map is missing debug_id`);
      continue;
    }
    if (mapDebugId !== bundleDebugId) {
      problems.push(`${jsPath}: bundle debug ID ${bundleDebugId} does not match map ${mapDebugId}`);
      continue;
    }

    if (!SPEC_DEBUG_ID.test(jsSource)) {
      problems.push(`${jsPath}: bundle is missing a spec-compliant //# debugId comment`);
      continue;
    }

    checked += 1;
  }

  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, checked };
};