import assert from 'node:assert/strict';
import test from 'node:test';
import { scrubLogText } from './log-scrub.mjs';

test('scrubLogText truncates to the default Sentry-safe length', () => {
  const long = `x${'a'.repeat(600)}`;
  assert.equal(scrubLogText(long).length, 512);
});

test('scrubLogText honors a custom max length', () => {
  const long = `y${'b'.repeat(40)}`;
  assert.equal(scrubLogText(long, 10).length, 10);
});