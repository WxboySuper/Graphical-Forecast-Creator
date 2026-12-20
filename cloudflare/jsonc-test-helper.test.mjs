import assert from 'node:assert/strict';
import test from 'node:test';
import { parseJsonc } from './jsonc-test-helper.mjs';

test('parseJsonc ignores comment markers inside strings', () => {
  const parsed = parseJsonc(`{
    // line comment
    "glob": "/assets/*",
    "deepGlob": "**/*",
    "url": "https://example.com/a//b",
    /* block comment */
    "list": ["/assets", "/assets/*",],
  }`);
  assert.deepEqual(parsed, {
    glob: '/assets/*',
    deepGlob: '**/*',
    url: 'https://example.com/a//b',
    list: ['/assets', '/assets/*'],
  });
});
