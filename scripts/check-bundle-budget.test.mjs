import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  analyzeBundle,
  eagerChunkClosure,
  entryChunkFromHtml,
  findBudgetFailures,
  LAZY_ROUTE_BROTLI_BUDGETS,
  listJsChunks,
  measureBytes,
} from './check-bundle-budget.mjs';

describe('bundle budget entry resolution', () => {
  it('prefers the module script over an earlier classic script', () => {
    const html =
      '<script src="/legacy.js"></script><script type="module" crossorigin src="/assets/index-abc.js"></script>';
    assert.equal(entryChunkFromHtml(html), 'assets/index-abc.js');
  });

  it('resolves a base-prefixed script path to the build root', () => {
    const html = '<script type="module" src="/gfc/assets/index-abc.js"></script>';
    assert.equal(entryChunkFromHtml(html, '/gfc/'), 'assets/index-abc.js');
  });

  it('resolves an absolute base URL to the build root', () => {
    const html = '<script type="module" src="https://beta.example.test/assets/index-abc.js"></script>';
    assert.equal(entryChunkFromHtml(html, 'https://beta.example.test'), 'assets/index-abc.js');
  });

  it('ignores cross-origin and non-JS script tags', () => {
    const html =
      '<script src="https://cdn.example.test/analytics.js"></script>' +
      '<script type="module" src="/assets/index-abc.js?cache=1"></script>';
    assert.equal(entryChunkFromHtml(html), 'assets/index-abc.js');
  });

  it('returns null when no JavaScript entry exists', () => {
    assert.equal(entryChunkFromHtml('<script type="module" src="/assets/index.css"></script>'), null);
    assert.equal(entryChunkFromHtml('<div>no scripts</div>'), null);
  });
});

describe('bundle budget chunk discovery', () => {
  it('includes nested chunks and ignores non-JS files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gfc-bundle-budget-'));
    try {
      mkdirSync(join(dir, 'chunks', 'nested'), { recursive: true });
      writeFileSync(join(dir, 'index.js'), '');
      writeFileSync(join(dir, 'index.css'), '');
      writeFileSync(join(dir, 'chunks', 'lazy.js'), '');
      writeFileSync(join(dir, 'chunks', 'nested', 'deep.js'), '');
      writeFileSync(join(dir, 'chunks', 'note.txt'), '');

      assert.deepEqual(listJsChunks(dir).sort(), [
        'chunks/lazy.js',
        'chunks/nested/deep.js',
        'index.js',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('follows transitive static imports and keeps lazy routes separate', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gfc-bundle-graph-'));
    try {
      mkdirSync(join(dir, 'assets'));
      writeFileSync(join(dir, 'assets', 'index.js'), "import './shared.js'; import './styles.css'; import('./ForecastPage-abc.js');");
      writeFileSync(join(dir, 'assets', 'shared.js'), 'export const shell = true;');
      writeFileSync(join(dir, 'assets', 'styles.css'), 'body { color: red; }');
      writeFileSync(join(dir, 'assets', 'ForecastPage-abc.js'), "import './shared.js'; import './feature.js';");
      writeFileSync(join(dir, 'assets', 'feature.js'), 'export const page = true;');

      const analysis = analyzeBundle({
        html: '<script type="module" src="/assets/index.js"></script>',
        buildDir: dir,
      });

      assert.deepEqual(analysis.rootChunks.sort(), ['index.js', 'shared.js']);
      assert.equal(analysis.rootChunks.includes('styles.css'), false);
      assert.equal(analysis.routes.length, 1);
      assert.equal(analysis.routes[0].id, 'forecast');
      assert.deepEqual(analysis.routes[0].incrementalChunks.sort(), ['ForecastPage-abc.js', 'feature.js']);
      assert.deepEqual(analysis.routes[0].chunks.sort(), ['ForecastPage-abc.js', 'feature.js', 'index.js', 'shared.js']);
      assert.deepEqual(eagerChunkClosure('ForecastPage-abc.js', join(dir, 'assets')).sort(), [
        'ForecastPage-abc.js', 'feature.js', 'shared.js',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('counts the background worker on root and excludes shared root chunks from fallback', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gfc-bundle-worker-fallback-'));
    try {
      const assetsDir = join(dir, 'assets');
      mkdirSync(assetsDir);
      const files = {
        'index.js': "import './shared.js'; import('./autoCategoricalProcessing-task.js'); import('./ForecastPage-route.js'); import('./unrelated.js');",
        'shared.js': 'export const shared = true;',
        'autoCategorical.worker-build.js': 'self.onmessage = () => {};',
        'autoCategoricalProcessing-task.js': "import './shared.js'; import './fallback-only.js';",
        'fallback-only.js': 'export const fallback = true;',
        'ForecastPage-route.js': 'export const forecast = true;',
        'unrelated.js': 'export const unrelated = true;',
      };
      for (const [name, source] of Object.entries(files)) writeFileSync(join(assetsDir, name), source);

      const analysis = analyzeBundle({
        html: '<script type="module" src="/assets/index.js"></script>',
        buildDir: dir,
      });
      const workerBytes = measureBytes(Buffer.from(files['autoCategorical.worker-build.js']));
      const rootBytes = measureBytes(Buffer.from(files['index.js'])).raw +
        measureBytes(Buffer.from(files['shared.js'])).raw + workerBytes.raw;
      const fallback = analysis.routes.find(({ id }) => id === 'categoricalFallback');
      const expectedFallbackBrotli = measureBytes(Buffer.from(files['autoCategoricalProcessing-task.js'])).brotli +
        measureBytes(Buffer.from(files['fallback-only.js'])).brotli;

      assert.equal(analysis.rootSize.raw, rootBytes);
      assert.deepEqual(analysis.backgroundWorkerChunks, ['autoCategorical.worker-build.js']);
      assert.equal(fallback.size.brotli, expectedFallbackBrotli);
      assert.equal(fallback.incrementalChunks.includes('shared.js'), false);
      const unknownRoute = analysis.routes.find(({ chunkPath }) => chunkPath.endsWith('unrelated.js'));
      assert.equal(unknownRoute.id, null);
      const failures = findBudgetFailures(analysis, assetsDir);
      assert.match(failures.find((failure) => failure.includes('No lazy-route budget configured')), /unrelated\.js/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports raw, gzip, and brotli byte counts for each file', () => {
    const source = Buffer.from('GFC bundle budget '.repeat(32));
    const sizes = measureBytes(source);
    assert.equal(sizes.raw, source.byteLength);
    assert.ok(sizes.gzip < sizes.raw);
    assert.ok(sizes.brotli < sizes.raw);
  });

  it('names the failed route, overage, and largest contributing chunks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gfc-bundle-failure-'));
    try {
      const routeChunk = 'ForecastPage-grown.js';
      writeFileSync(join(dir, routeChunk), 'forecast route chunk');
      const routes = Object.keys(LAZY_ROUTE_BROTLI_BUDGETS).map((id) => ({
        id,
        chunkPath: `${id}.js`,
        chunks: [],
        incrementalChunks: [],
        size: { raw: 0, gzip: 0, brotli: 0 },
      }));
      const forecast = routes.find((route) => route.id === 'forecast');
      forecast.size.brotli = LAZY_ROUTE_BROTLI_BUDGETS.forecast + 3 * 1024;
      forecast.incrementalChunks = [routeChunk];
      const failures = findBudgetFailures(
        {
          entryPath: 'assets/index.js',
          entrySize: { raw: 100 },
          rootChunks: [],
          rootSize: { gzip: 0, brotli: 0 },
          backgroundWorkerChunks: [],
          backgroundWorkerSize: { gzip: 0, brotli: 0 },
          routes,
          allChunks: [],
          totalSize: { raw: 0 },
        },
        dir
      );

      assert.equal(failures.length, 1);
      assert.match(failures[0], /Lazy route forecast budget exceeded by 3\.0 KiB/);
      assert.match(failures[0], /ForecastPage-grown\.js/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
