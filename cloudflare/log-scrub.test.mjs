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

test('scrubLogText falls back to the default length for invalid max lengths', () => {
  const long = 'z'.repeat(600);
  for (const invalid of [0, -1, Number.NaN]) {
    assert.equal(scrubLogText(long, invalid).length, 512);
  }
});

test('scrubLogText redacts emails, identifiers, secrets, bearer tokens, and URL queries', () => {
  const scrubbed = scrubLogText(
    'failed for test@example.com cus_123456 user_999 sk_live_secret whsec_abc '
    + 'Authorization: Bearer abc123 https://example.com/x?token=hidden userId=user_555',
  );
  for (const secret of ['test@example.com', 'cus_123456', 'user_999', 'sk_live_secret', 'whsec_abc', 'abc123', 'token=hidden', 'user_555']) {
    assert.ok(!scrubbed.includes(secret), `scrubbed text must not include ${secret}`);
  }
  assert.match(scrubbed, /\[redacted\]/);
  assert.match(scrubbed, /Bearer \[redacted\]/);
  assert.ok(scrubbed.includes('https://example.com'));
});
