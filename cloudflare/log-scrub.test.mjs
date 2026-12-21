import assert from 'node:assert/strict';
import test from 'node:test';
import { scrubLogText } from './log-scrub.mjs';

const REDACTED = '[redacted]';

test('scrubLogText truncates to the default Sentry-safe length', () => {
  const long = `x${'a'.repeat(600)}`;
  assert.equal(scrubLogText(long).length, 512);
});

test('scrubLogText honors a custom max length', () => {
  const long = `y${'b'.repeat(40)}`;
  assert.equal(scrubLogText(long, 10).length, 10);
});

test('scrubLogText falls back to 512 when maxLength is invalid', () => {
  const long = `z${'c'.repeat(600)}`;
  assert.equal(scrubLogText(long, 0).length, 512);
  assert.equal(scrubLogText(long, -1).length, 512);
  assert.equal(scrubLogText(long, Number.NaN).length, 512);
});

test('scrubLogText redacts emails, secrets, account ids, bearer tokens, and URL queries', () => {
  const input = [
    'user@example.com',
    'sk_live_abcd1234',
    'whsec_testsecret',
    'cus_stripecustomer',
    'clerk_id: user_abc123',
    'Bearer eyJhbGciOiJIUzI1NiJ9.token',
    'see https://api.example.com/path?token=secret&foo=bar for details',
  ].join('   ');

  const out = scrubLogText(input);
  assert.match(out, new RegExp(REDACTED));
  assert.doesNotMatch(out, /user@example\.com/);
  assert.doesNotMatch(out, /sk_live_abcd1234/);
  assert.doesNotMatch(out, /whsec_testsecret/);
  assert.doesNotMatch(out, /cus_stripecustomer/);
  assert.doesNotMatch(out, /user_abc123/);
  assert.doesNotMatch(out, /eyJhbGciOiJIUzI1NiJ9/);
  assert.doesNotMatch(out, /token=secret/);
  const urls = out.match(/https?:\/\/\S+/g) ?? [];
  assert.equal(urls.length, 1);
  assert.equal(new URL(urls[0]).origin, 'https://api.example.com');
  assert.equal(new URL(urls[0]).search, '');
});

test('scrubLogText collapses whitespace', () => {
  assert.equal(scrubLogText('  hello \n\t world  '), 'hello world');
});
