import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDynamicModuleImports, getEagerModuleImports } from './lib/bundle-imports.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const BUILD_DIR = resolve(ROOT, 'build');
const BUILD_ASSETS_DIR = resolve(BUILD_DIR, 'assets');
const KIB = 1024;

/** Maximum accepted raw size for the entry file itself. */
export const ENTRY_CHUNK_BUDGET_BYTES = 400 * KIB;

/** Maximum accepted Brotli size for JS needed to open `/`. */
export const ROOT_FIRST_LOAD_BROTLI_BUDGET_BYTES = 540 * KIB;

/**
 * Maximum accepted Brotli size for each direct lazy page load, including the
 * entry's eager dependencies. Budgets leave roughly 8-12% over the current
 * local build so a workspace can grow without changing `/`'s limit.
 */
export const LAZY_ROUTE_BROTLI_BUDGETS = Object.freeze({
  tropical: 540 * KIB,
  collaborate: 540 * KIB,
  categoricalFallback: 84 * KIB,
  customProducts: 550 * KIB,
  forecast: 870 * KIB,
  mesoscale: 740 * KIB,
  winter: 550 * KIB,
  verification: 805 * KIB,
  monitor: 740 * KIB,
  cloudLibrary: 555 * KIB,
  admin: 545 * KIB,
  yearInForecasting: 575 * KIB,
  sharedForecast: 720 * KIB,
});

/** The App starts this worker in the background, so it can compete for bandwidth on first load. */
export const BACKGROUND_WORKER_BROTLI_BUDGET_BYTES = 21.5 * KIB;

/** Maximum accepted raw size for all emitted JS, including workers. */
export const TOTAL_JS_BUDGET_BYTES = 4000 * KIB;

/** Stable unhashed chunk stems map to explicit budget policy keys. */
const ROUTE_CHUNK_PATTERNS = Object.freeze([
  ['tropical', /(?:^|\/)TropicalWorkspacePage-[^/]+\.js$/],
  ['collaborate', /(?:^|\/)CollaborationRoomPage-[^/]+\.js$/],
  ['categoricalFallback', /(?:^|\/)autoCategoricalProcessing-[^/]+\.js$/],
  ['customProducts', /(?:^|\/)CustomProductsPage-[^/]+\.js$/],
  ['forecast', /(?:^|\/)ForecastPage-[^/]+\.js$/],
  ['mesoscale', /(?:^|\/)MesoscalePage-[^/]+\.js$/],
  ['winter', /(?:^|\/)WinterPage-[^/]+\.js$/],
  ['verification', /(?:^|\/)VerificationPage-[^/]+\.js$/],
  ['monitor', /(?:^|\/)MonitorPage-[^/]+\.js$/],
  ['cloudLibrary', /(?:^|\/)CloudLibraryPage-[^/]+\.js$/],
  ['admin', /(?:^|\/)AdminPage-[^/]+\.js$/],
  ['yearInForecasting', /(?:^|\/)YearInForecastingPage-[^/]+\.js$/],
  ['sharedForecast', /(?:^|\/)SharedForecastPage-[^/]+\.js$/],
]);

const SCRIPT_TAG_PATTERN = /<script\b([^>]*)>/gi;
const SRC_ATTRIBUTE_PATTERN = /\bsrc\s*=\s*"([^"]+)"/i;

/** Returns true for a relative JavaScript module URL, ignoring cache/query suffixes. */
const isRelativeJsSpecifier = (specifier) => {
  const path = specifier.split(/[?#]/, 1)[0];
  return (path.startsWith('./') || path.startsWith('../')) && path.endsWith('.js');
};

/**
 * Resolves a script URL from build/index.html to a path relative to the build
 * root, honouring Vite's `base` (including an absolute base URL). Returns null
 * for cross-origin scripts so a CDN tag is never mistaken for the entry chunk.
 *
 * @param {string} src
 * @param {string} base
 * @returns {string | null}
 */
const resolveScriptPath = (src, base) => {
  try {
    const baseUrl = new URL(base, 'http://localhost');
    const resolved = new URL(src, baseUrl);
    if (resolved.origin !== baseUrl.origin) return null;
    const basePath = baseUrl.pathname.endsWith('/') ? baseUrl.pathname : `${baseUrl.pathname}/`;
    const pathname = resolved.pathname.startsWith(basePath)
      ? resolved.pathname.slice(basePath.length)
      : resolved.pathname.replace(/^\/+/, '');
    return pathname;
  } catch {
    return null;
  }
};

/**
 * Finds the entry script chunk in built HTML. Prefers the module script Vite
 * emits, ignores non-JS and cross-origin scripts, and strips query strings.
 *
 * @param {string} html
 * @param {string} [base]
 * @returns {string | null}
 */
export const entryChunkFromHtml = (html, base = '/') => {
  const scripts = [...html.matchAll(SCRIPT_TAG_PATTERN)]
    .map((tag) => ({
      attributes: tag[1],
      src: SRC_ATTRIBUTE_PATTERN.exec(tag[1])?.[1] ?? null,
    }))
    .filter((script) => script.src !== null)
    .map((script) => ({ ...script, path: resolveScriptPath(script.src, base) }))
    .filter((script) => script.path !== null && script.path.endsWith('.js'));

  const entry = scripts.find((script) => /\btype\s*=\s*"module"/i.test(script.attributes)) ?? scripts[0];
  return entry?.path ?? null;
};

/**
 * Lists JavaScript chunk paths relative to an asset directory, including any
 * nested output directories.
 *
 * @param {string} dir
 * @param {string} [prefix]
 * @returns {string[]}
 */
export const listJsChunks = (dir, prefix = '') => {
  const chunks = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      chunks.push(...listJsChunks(resolve(dir, entry.name), relativePath));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      chunks.push(relativePath);
    }
  }
  return chunks;
};

/** Measures the raw file and its gzip-9 and Brotli-11 transfer sizes. */
export const measureBytes = (buffer) => ({
  raw: buffer.byteLength,
  gzip: gzipSync(buffer, { level: 9 }).byteLength,
  brotli: brotliCompressSync(buffer, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).byteLength,
});

/** Walks a static-import graph using an import lookup shared by both analyzers. */
const buildEagerChunkClosure = (startPath, getImports) => {
  const chunks = new Set();
  /** Visits each emitted JS chunk once and follows its local static imports. */
  const visit = (relativePath) => {
    if (chunks.has(relativePath)) return;
    chunks.add(relativePath);
    const imports = getImports(relativePath);
    if (!imports) throw new Error(`Static import target ${relativePath} is missing from build/assets.`);
    imports
      .filter(isRelativeJsSpecifier)
      .map((specifier) => posix.normalize(posix.join(posix.dirname(relativePath), specifier.split(/[?#]/, 1)[0])))
      .forEach(visit);
  };
  visit(startPath);
  return [...chunks];
};

/**
 * Returns JS chunks that must be fetched with `startPath`, following transitive
 * static imports only. Dynamic imports remain separate route boundaries.
 *
 * @param {string} startPath Path relative to `assetsDir`.
 * @param {string} assetsDir
 * @returns {string[]}
 */
export const eagerChunkClosure = (startPath, assetsDir) => {
  return buildEagerChunkClosure(startPath, (relativePath) => {
    const absolutePath = resolve(assetsDir, relativePath);
    if (!existsSync(absolutePath)) throw new Error(`Static import target ${relativePath} is missing from build/assets.`);
    const source = readFileSync(absolutePath, 'utf8');
    return getEagerModuleImports(source);
  });
};

/** Adds the raw and compressed sizes of a chunk set. */
const sumChunkSizes = (chunks, sizeByChunk) =>
  chunks.reduce(
    (sum, chunk) => {
      const size = sizeByChunk.get(chunk);
      sum.raw += size.raw;
      sum.gzip += size.gzip;
      sum.brotli += size.brotli;
      return sum;
    },
    { raw: 0, gzip: 0, brotli: 0 }
  );

/** Looks up the route budget key for a generated page chunk. */
const routeIdForChunk = (chunkPath) => ROUTE_CHUNK_PATTERNS.find(([, pattern]) => pattern.test(chunkPath))?.[0] ?? null;

/** Identifies the categorical worker that starts with the app shell. */
const isBackgroundWorker = (chunkPath) => /(?:^|\/)autoCategorical\.worker-[^/]+\.js$/.test(chunkPath);

/**
 * Measures the entry eager closure and every direct lazy route closure.
 * Route totals are unions with the root eager closure, so a deep link and an
 * in-app navigation receive the same budget.
 *
 * @param {{ html: string, buildDir: string, base?: string }} options
 */
export const analyzeBundle = ({ html, buildDir, base = '/' }) => {
  const entryPath = entryChunkFromHtml(html, base);
  if (!entryPath) throw new Error('Could not locate the entry JS chunk in build/index.html.');

  const assetsDir = resolve(buildDir, 'assets');
  const entryAssetPath = entryPath.replace(/^assets\//, '');
  const entrySource = readFileSync(resolve(assetsDir, entryAssetPath), 'utf8');
  const allChunks = listJsChunks(assetsDir);
  const eagerImportsByChunk = new Map();
  const sizeByChunk = new Map();
  for (const chunk of allChunks) {
    const buffer = readFileSync(resolve(assetsDir, chunk));
    eagerImportsByChunk.set(chunk, getEagerModuleImports(buffer.toString('utf8')));
    sizeByChunk.set(chunk, measureBytes(buffer));
  }
  /** Looks up the static closure of an emitted JavaScript route chunk. */
  const getClosure = (startPath) => buildEagerChunkClosure(
    startPath,
    (relativePath) => eagerImportsByChunk.get(relativePath)
  );
  const staticEntryChunks = getClosure(entryAssetPath);
  const backgroundWorkerChunks = allChunks.filter(isBackgroundWorker);
  const entryChunks = [...new Set([...staticEntryChunks, ...backgroundWorkerChunks])];
  const entryChunkSet = new Set(entryChunks);
  const routeImports = getDynamicModuleImports(entrySource).filter(isRelativeJsSpecifier);
  const routes = routeImports.map((specifier) => {
    const cleanSpecifier = specifier.split(/[?#]/, 1)[0];
    const chunkPath = posix.normalize(posix.join(posix.dirname(entryAssetPath), cleanSpecifier));
    const routeId = routeIdForChunk(chunkPath);
    const routeOnlyChunks = getClosure(chunkPath);
    const isPageRoute = routeId !== 'categoricalFallback';
    const incrementalChunks = routeOnlyChunks.filter((chunk) => !entryChunkSet.has(chunk));
    const routeChunks = isPageRoute ? [...new Set([...entryChunks, ...routeOnlyChunks])] : incrementalChunks;
    return {
      id: routeId,
      chunkPath,
      chunks: routeChunks,
      size: sumChunkSizes(routeChunks, sizeByChunk),
      incrementalChunks: isPageRoute ? incrementalChunks : routeChunks,
    };
  });

  return {
    entryPath,
    entrySize: sizeByChunk.get(entryAssetPath),
    rootChunks: entryChunks,
    rootSize: sumChunkSizes(entryChunks, sizeByChunk),
    backgroundWorkerChunks,
    backgroundWorkerSize: sumChunkSizes(backgroundWorkerChunks, sizeByChunk),
    routes,
    allChunks,
    totalSize: allChunks.reduce(
      (sum, chunk) => {
        sum.raw += sizeByChunk.get(chunk).raw;
        return sum;
      },
      { raw: 0 }
    ),
  };
};

/** Formats byte counts as kibibytes for human-readable reports. */
const formatKiB = (bytes) => `${(bytes / KIB).toFixed(1)} KiB`;

/** Converts a route identifier to the label used in checker output. */
const routeDisplayName = (id) =>
  id === 'categoricalFallback'
    ? 'auto-categorical fallback'
    : id.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`).trim();

/** Lists the five largest Brotli contributors for a set of emitted chunks. */
const largestChunks = (chunks, assetsDir) =>
  chunks
    .map((chunk) => ({ chunk, brotli: measureBytes(readFileSync(resolve(assetsDir, chunk))).brotli }))
    .sort((a, b) => b.brotli - a.brotli)
    .slice(0, 5)
    .map(({ chunk, brotli }) => `${chunk} (${formatKiB(brotli)} brotli)`)
    .join(', ');

/** Formats a compressed-size budget failure with its largest contributors. */
const budgetFailure = ({ name, actualBytes, budgetBytes, contributors }) => {
  const excessBytes = actualBytes - budgetBytes;
  return `${name} budget exceeded by ${formatKiB(excessBytes)} ` +
    `(${formatKiB(actualBytes)} Brotli / ${formatKiB(budgetBytes)} budget). ` +
    `Largest contributing chunks: ${contributors}.`;
};

/** Describes a configured lazy-route budget failure, or returns null when within budget. */
const routeBudgetFailure = (route, assetsDir) => {
  if (!route.id) {
    return `No lazy-route budget configured for ${route.chunkPath} (${formatKiB(route.size.brotli)} Brotli). ` +
      `Add a measured route limit. Largest contributing chunks: ${largestChunks(route.incrementalChunks, assetsDir)}.`;
  }
  const budget = LAZY_ROUTE_BROTLI_BUDGETS[route.id];
  if (route.size.brotli <= budget) return null;
  return budgetFailure({
    name: `Lazy route ${routeDisplayName(route.id)}`,
    actualBytes: route.size.brotli,
    budgetBytes: budget,
    contributors: largestChunks(route.incrementalChunks, assetsDir),
  });
};

/** Validates all budgets and returns the errors for script and test callers. */
export const findBudgetFailures = (analysis, assetsDir) => {
  const failures = [];
  if (analysis.entrySize.raw > ENTRY_CHUNK_BUDGET_BYTES) {
    failures.push(
      `Entry chunk budget exceeded by ${formatKiB(analysis.entrySize.raw - ENTRY_CHUNK_BUDGET_BYTES)} ` +
        `(${analysis.entryPath} is ${formatKiB(analysis.entrySize.raw)} raw / ` +
        `${formatKiB(ENTRY_CHUNK_BUDGET_BYTES)} budget).`
    );
  }
  if (analysis.rootSize.brotli > ROOT_FIRST_LOAD_BROTLI_BUDGET_BYTES) {
    failures.push(
      budgetFailure({
        name: 'First-load `/`',
        actualBytes: analysis.rootSize.brotli,
        budgetBytes: ROOT_FIRST_LOAD_BROTLI_BUDGET_BYTES,
        contributors: largestChunks(analysis.rootChunks, assetsDir),
      })
    );
  }
  if (analysis.backgroundWorkerSize.brotli > BACKGROUND_WORKER_BROTLI_BUDGET_BYTES) {
    failures.push(
      `Background worker budget exceeded by ${formatKiB(analysis.backgroundWorkerSize.brotli - BACKGROUND_WORKER_BROTLI_BUDGET_BYTES)} ` +
        `(${formatKiB(analysis.backgroundWorkerSize.brotli)} Brotli / ${formatKiB(BACKGROUND_WORKER_BROTLI_BUDGET_BYTES)} budget). ` +
        `Worker chunks: ${analysis.backgroundWorkerChunks.join(', ')}.`
    );
  }

  failures.push(...analysis.routes.map((route) => routeBudgetFailure(route, assetsDir)).filter(Boolean));

  if (analysis.totalSize.raw > TOTAL_JS_BUDGET_BYTES) {
    failures.push(
      `Total JS budget exceeded by ${formatKiB(analysis.totalSize.raw - TOTAL_JS_BUDGET_BYTES)} ` +
        `(${formatKiB(analysis.totalSize.raw)} raw across ${analysis.allChunks.length} chunks / ` +
        `${formatKiB(TOTAL_JS_BUDGET_BYTES)} budget). Largest chunks: ${largestChunks(analysis.allChunks, assetsDir)}.`
    );
  }
  return failures;
};

/** Prints successful entry and first-load budget checks. */
const printRootBudgetResults = (analysis) => {
  if (analysis.entrySize.raw <= ENTRY_CHUNK_BUDGET_BYTES) {
    console.log(`Entry chunk OK: ${analysis.entryPath} (${formatKiB(analysis.entrySize.raw)} raw / ${formatKiB(ENTRY_CHUNK_BUDGET_BYTES)} budget).`);
  }
  if (analysis.rootSize.brotli <= ROOT_FIRST_LOAD_BROTLI_BUDGET_BYTES) {
    console.log(`First-load / OK: ${formatKiB(analysis.rootSize.brotli)} Brotli across ${analysis.rootChunks.length} chunks (${formatKiB(ROOT_FIRST_LOAD_BROTLI_BUDGET_BYTES)} budget).`);
  }
  if (analysis.backgroundWorkerSize.brotli <= BACKGROUND_WORKER_BROTLI_BUDGET_BYTES) {
    console.log(`Background worker OK: ${formatKiB(analysis.backgroundWorkerSize.brotli)} Brotli (${formatKiB(BACKGROUND_WORKER_BROTLI_BUDGET_BYTES)} budget).`);
  }
};

/** Prints successful lazy-route budgets. */
const printRouteBudgetResults = (routes) => {
  for (const route of routes) {
    if (!route.id || route.size.brotli > LAZY_ROUTE_BROTLI_BUDGETS[route.id]) continue;
    console.log(`Lazy route OK: ${routeDisplayName(route.id)} (${formatKiB(route.size.brotli)} Brotli across ${route.chunks.length} chunks / ${formatKiB(LAZY_ROUTE_BROTLI_BUDGETS[route.id])} budget).`);
  }
};

/** Prints successful total-JS budget. */
const printTotalBudgetResult = (analysis) => {
  if (analysis.totalSize.raw <= TOTAL_JS_BUDGET_BYTES) {
    console.log(`Total JS OK: ${formatKiB(analysis.totalSize.raw)} raw across ${analysis.allChunks.length} chunks (${formatKiB(TOTAL_JS_BUDGET_BYTES)} budget).`);
  }
};

/** Reports failures to stderr and sets a failing process status when needed. */
const printFailures = (failures) => {
  for (const failure of failures) console.error(failure);
  if (failures.length > 0) process.exitCode = 1;
};

/** Prints successful budget checks and reports any failures. */
const printBudgetResults = (analysis, failures) => {
  printRootBudgetResults(analysis);
  printRouteBudgetResults(analysis.routes);
  printTotalBudgetResult(analysis);
  printFailures(failures);
};

/** Runs the checker against the generated build directory. */
const main = () => {
  const html = readFileSync(resolve(BUILD_DIR, 'index.html'), 'utf8');
  const analysis = (() => {
    try {
      return analyzeBundle({ html, buildDir: BUILD_DIR, base: process.env.PUBLIC_URL || '/' });
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
      return null;
    }
  })();
  if (!analysis) return;

  printBudgetResults(analysis, findBudgetFailures(analysis, BUILD_ASSETS_DIR));
};

const isDirectExecution = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  main();
}
