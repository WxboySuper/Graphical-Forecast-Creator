import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PRODUCTION_D1_ID_PLACEHOLDER,
  productionD1DatabaseIdFrom,
  renderProductionClerkD1Config,
} from './prepare-production-clerk-d1-config.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UUID = '0f1e2d3c-4b5a-4968-8778-6a5b4c3d2e1f';

test('the D1 database id must be the UUID that wrangler d1 create returns', () => {
  assert.equal(productionD1DatabaseIdFrom(` ${UUID} \n`), UUID);
  for (const bad of ['', '   ', 'SET_AFTER_CREATING_PRODUCTION_D1', 'gfc-production', `${UUID}x`, UUID.slice(0, 30)]) {
    assert.throws(() => productionD1DatabaseIdFrom(bad), /PRODUCTION_D1_DATABASE_ID must contain the UUID/);
  }
});

test('rendering replaces only the D1 id marker and leaves the hostname placeholder for cutover', () => {
  const template = '{ "d1": "SET_AFTER_CREATING_PRODUCTION_D1", "origin": "https://SET_PRODUCTION_CLERK_D1_HOSTNAME" }';
  const rendered = renderProductionClerkD1Config(template, UUID);
  assert.equal(rendered, `{ "d1": "${UUID}", "origin": "https://SET_PRODUCTION_CLERK_D1_HOSTNAME" }`);
});

test('rendering refuses a template without the marker, so a changed template cannot skip the id', () => {
  assert.throws(
    () => renderProductionClerkD1Config('{ "d1": "something-else" }', UUID),
    /missing its database id marker/,
  );
});

test('the committed production config carries the marker and no real database id', () => {
  const source = readFileSync(path.join(repoRoot, 'cloudflare/wrangler.production.clerk-d1.jsonc'), 'utf8');
  assert.equal(PRODUCTION_D1_ID_PLACEHOLDER, 'SET_AFTER_CREATING_PRODUCTION_D1');
  assert.ok(source.includes(PRODUCTION_D1_ID_PLACEHOLDER));
  assert.doesNotMatch(source, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
});

test('the generated production config is git-ignored, so the injected id is never committed', () => {
  const gitignore = readFileSync(path.join(repoRoot, '.gitignore'), 'utf8');
  assert.match(gitignore, /^cloudflare\/wrangler\.production\.clerk-d1\.generated\.jsonc$/m);
});

test('a rendered config names the production app hostname and keeps no placeholder', () => {
  const source = readFileSync(path.join(repoRoot, 'cloudflare/wrangler.production.clerk-d1.jsonc'), 'utf8');
  const rendered = renderProductionClerkD1Config(source, UUID);
  assert.match(rendered, /"pattern": "app\.gfcweather\.com"/);
  assert.doesNotMatch(rendered, /SET_[A-Z0-9_]+"/);
});
