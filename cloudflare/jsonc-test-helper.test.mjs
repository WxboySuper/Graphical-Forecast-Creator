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

test('parseJsonc handles escapes, mixed comment markers, and comma closures in strings', () => {
  const source = String.raw`{
    "escaped": "a\\\"//b",
    "comma": "x, ]}",
    "trailing": [1, 2, /* inline comment */ ],
    /* block // with line marker */
    // line /* with block marker
    "slash": "/* not a comment */"
  }`;
  assert.deepEqual(parseJsonc(source), {
    escaped: 'a\\"//b',
    comma: 'x, ]}',
    trailing: [1, 2],
    slash: '/* not a comment */',
  });
});

test('parseJsonc rejects an unterminated block comment', () => {
  assert.throws(() => parseJsonc('{"a": 1} /* unterminated'), SyntaxError);
});

test('parseJsonc treats block comments as token separators', () => {
  assert.throws(() => parseJsonc('{"a": 1/*comment*/2}'), SyntaxError);
});

test('parseJsonc handles line comments as separators, trailing-comma gaps, and EOF comments', () => {
  assert.throws(() => parseJsonc('{"a": 1//comment\n2}'), SyntaxError);
  assert.deepEqual(parseJsonc('{"a": 1, // trailing comma\n}'), { a: 1 });
  assert.deepEqual(parseJsonc('{"a": 1} // end comment'), { a: 1 });
});
