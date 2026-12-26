import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLines, summarize } from './check-entitlement-sync.mjs';

test('counts total and premium entitlement rows without exposing row data', () => {
  const rows = parseLines('{"premiumActive":true}\n{"data":{"premiumActive":false}}\n{"data_json":"{\\"premiumActive\\":true}"}', 'fixture');
  assert.deepEqual(summarize(rows, 'fixture'), { total: 3, premium: 2 });
});

test('rejects malformed export lines with a line number', () => {
  assert.throws(() => parseLines('{}\nnope', 'fixture'), /line 2/);
});

test('keeps source line numbers when blank lines precede malformed JSON', () => {
  assert.throws(() => parseLines('\nnope', 'fixture'), /line 2/);
});
