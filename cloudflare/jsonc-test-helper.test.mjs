import assert from 'node:assert/strict';
import test from 'node:test';
import { parseJsonc } from './jsonc-test-helper.mjs';

test('parses JSONC comments and trailing commas without changing string values', () => {
  const config = parseJsonc(`{
    // whole-line comment
    "schema": "https://example.test/schema.json",
    "note": "keep // and /* inside strings",
    "assets": { "run_worker_first": ["/*"], }, /* block comment */
  }`);
  assert.equal(config.schema, 'https://example.test/schema.json');
  assert.equal(config.note, 'keep // and /* inside strings');
  assert.deepEqual(config.assets.run_worker_first, ['/*']);
});
