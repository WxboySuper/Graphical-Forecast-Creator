import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const { flags } = JSON.parse(readFileSync(new URL('../server/flags.json', import.meta.url), 'utf8'));
const production = (name) => flags[name]?.values?.production ?? flags[name]?.default;

// Live in production since v2 (tag v2.8). A release from main must not take them away.
const SHIPPED_IN_V2 = [
  'outlookLandMasking',
  'customWorkspace',
  'mesoscaleWorkspace',
  'mesoscaleDerivedParameters',
  'paintBucketTool',
  'kmzExport',
  'populationEstimate',
];

test('features shipped in v2 stay on for production', () => {
  assert.deepEqual(SHIPPED_IN_V2.filter((name) => production(name) !== true), []);
});
