import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  debugIdFromBundleSource,
  debugIdFromMapSource,
  verifyLocalDebugIdAlignment,
} from './sentry-debug-id-alignment.mjs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('sentry debug id alignment', () => {
  const debugId = '11111111-1111-4111-8111-111111111111';

  it('reads spec-compliant debug IDs from bundles and maps', () => {
    const bundle = `console.log(1);\n//# debugId=${debugId}\n`;
    const map = JSON.stringify({ version: 3, debug_id: debugId });
    assert.equal(debugIdFromBundleSource(bundle), debugId);
    assert.equal(debugIdFromMapSource(map), debugId);
  });

  it('skips bundles that only have injected placeholders when no source map exists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gfc-sentry-align-'));
    const jsPath = join(dir, 'chunk.js');
    writeFileSync(
      jsPath,
      `!function(){try{var e="undefined"!=typeof window?window:"undefined"!=typeof global?global:"undefined"!=typeof globalThis?globalThis:"undefined"!=typeof self?self:{};e._sentryDebugIds=e._sentryDebugIds||{};e._sentryDebugIds["chunk.js"]="sentry-dbid-${debugId}";}catch(e){}}();\n`,
    );
    const result = verifyLocalDebugIdAlignment(dir);
    assert.deepEqual(result, { ok: true, checked: 0 });
  });

  it('flags bundles without a spec-compliant debugId comment when a map is present', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gfc-sentry-align-'));
    const jsPath = join(dir, 'chunk.js');
    const mapPath = `${jsPath}.map`;
    writeFileSync(jsPath, 'console.log(1);\n');
    writeFileSync(mapPath, JSON.stringify({ version: 3, debug_id: debugId }));
    const result = verifyLocalDebugIdAlignment(dir);
    assert.equal(result.ok, false);
    assert.match(result.problems[0], /missing \/\/# debugId=/);
  });

  it('rejects injected-only debug IDs when the companion map is present', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gfc-sentry-align-'));
    const jsPath = join(dir, 'chunk.js');
    const mapPath = `${jsPath}.map`;
    writeFileSync(
      jsPath,
      `!function(){try{var e="undefined"!=typeof window?window:"undefined"!=typeof global?global:"undefined"!=typeof globalThis?globalThis:"undefined"!=typeof self?self:{};e._sentryDebugIds=e._sentryDebugIds||{};e._sentryDebugIds["chunk.js"]="sentry-dbid-${debugId}";}catch(e){}}();\n`,
    );
    writeFileSync(mapPath, JSON.stringify({ version: 3, debug_id: debugId }));
    const result = verifyLocalDebugIdAlignment(dir);
    assert.equal(result.ok, false);
    assert.match(result.problems[0], /spec-compliant/);
  });

  it('accepts aligned bundle and map files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gfc-sentry-align-'));
    const jsPath = join(dir, 'chunk.js');
    writeFileSync(jsPath, `console.log(1);\n//# debugId=${debugId}\n`);
    writeFileSync(`${jsPath}.map`, JSON.stringify({ version: 3, debug_id: debugId }));
    const result = verifyLocalDebugIdAlignment(dir);
    assert.deepEqual(result, { ok: true, checked: 1 });
  });
});