import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getDynamicModuleImports, getEagerModuleImports, literalImportValue } from './bundle-imports.mjs';

test('finds static imports and re-exports, including side-effect imports', () => {
  const source = `
    import './turf-side-effect.js';
    import { polygon } from './turf-vendor.js';
    export { area } from '@turf/area';
    export * from './turf-export.js';
    export const value = 1;
  `;
  assert.deepEqual(getEagerModuleImports(source), [
    './turf-side-effect.js', './turf-vendor.js', '@turf/area', './turf-export.js',
  ]);
});

test('ignores lazy imports, strings, and preload tables', () => {
  const source = `
    const dependencies = ['assets/turf-vendor.js'];
    const load = () => import('./turf-vendor.js');
    const description = "import './turf-comment.js'";
    // import './turf-comment.js';
  `;
  assert.deepEqual(getEagerModuleImports(source), []);
});

test('parses import.meta and top-level await in emitted module syntax', () => {
  const source = 'const assetBase = import.meta.url; await Promise.resolve(assetBase);';
  assert.deepEqual(getEagerModuleImports(source), []);
  assert.deepEqual(getDynamicModuleImports(source), []);
});

test('finds literal dynamic imports in string and template form', () => {
  const source = `
    const loadForecast = () => import('./ForecastPage.js');
    const loadMonitor = () => import(\`./MonitorPage.js\`);
    const loadRuntimeRoute = (name) => import(name);
  `;
  assert.deepEqual(getDynamicModuleImports(source), ['./ForecastPage.js', './MonitorPage.js']);
});

test('reads Babel and ESTree string literals and ignores unresolved templates', () => {
  assert.equal(literalImportValue({ type: 'StringLiteral', value: './babel.js' }), './babel.js');
  assert.equal(literalImportValue({ type: 'Literal', value: './estree.js' }), './estree.js');
  assert.equal(literalImportValue({ type: 'Literal', value: 4 }), null);
  assert.equal(literalImportValue({ type: 'TemplateLiteral', expressions: [], quasis: [{ value: { cooked: null } }] }), null);
  assert.equal(literalImportValue({ type: 'TemplateLiteral', expressions: [], quasis: [] }), null);
});
