import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Regression test for #2546: stable/2.x shipped REPLACE_WITH_ placeholders in the
// feedback Worker's Cloudflare Access config, and deploys read these files as-is.
const CONFIGS = ['wrangler.feedback.jsonc', 'wrangler.telemetry.jsonc'];

test('the deployed Wrangler configs carry no placeholder values', async () => {
  for (const name of CONFIGS) {
    const text = await readFile(new URL(`./${name}`, import.meta.url), 'utf8');
    // Wrangler reads .jsonc, so strip whole-line comments before parsing; a comment must not fail this check.
    const config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
    for (const [key, value] of Object.entries(config.vars ?? {})) {
      assert.doesNotMatch(String(value), /REPLACE_WITH_/, `${name} vars.${key} is still a placeholder`);
    }
    assert.doesNotMatch(text, /REPLACE_WITH_/, `${name} still contains a placeholder`);
  }
});
