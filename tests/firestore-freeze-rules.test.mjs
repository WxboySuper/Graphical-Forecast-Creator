import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Static checks for the prepared cutover freeze rules. These run without the
// Firestore emulator: they compare the freeze file against firestore.rules
// structurally. The freeze file is never deployed by any workflow.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CURRENT_RULES = path.join(ROOT, 'firestore.rules');
const FREEZE_RULES = path.join(ROOT, 'server', 'cutover', 'firestore.freeze.rules');
const WRITE_OPS = ['write', 'create', 'update', 'delete'];

/** Removes // comments and collapses whitespace so formatting differences are ignored. */
const normalize = (text) => text.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').trim();

/**
 * Returns every `function name(...) { ... }` in the rules, normalized, in
 * source order. Helpers sit inside the database match block, so they are found
 * by name rather than by position. Bodies are matched by brace depth; string
 * literals are not skipped, so this relies on their braces being balanced
 * (as in `[0-9]{4}`).
 */
const extractHelpers = (text) => {
  const helpers = [];
  for (const start of text.matchAll(/\bfunction\s+\w+\s*\(/g)) {
    let depth = 0;
    let end = text.indexOf('{', start.index);
    for (; end < text.length; end += 1) {
      if (text[end] === '{') depth += 1;
      if (text[end] === '}') depth -= 1;
      if (depth === 0) break;
    }
    helpers.push(normalize(text.slice(start.index, end + 1)));
  }
  return helpers.join('\n');
};

/**
 * Splits rules into the shared helper functions and a flat list of allow
 * statements, each tagged with the match path it sits under.
 */
const RULE_TOKEN = /\bmatch\s+(\S+)\s*\{|\ballow\s+([a-z, ]+?)\s*:\s*([^;]+?)\s*;|([{}])/g;

const openMatch = (state, matchPath) => {
  state.depth += 1;
  state.stack.push({ path: matchPath, depth: state.depth });
  // Record the whole parent chain so that re-nesting a block counts as a difference.
  state.matchPaths.push(state.stack.map((block) => block.path).join(' > '));
};

const recordAllow = (state, [, , ops, condition]) => {
  state.allows.push({
    path: state.stack.at(-1)?.path ?? '',
    ops: ops.split(',').map((op) => op.trim()).filter(Boolean),
    condition: normalize(condition).replace(/^if\s+/, ''),
  });
};

const closeBlock = (state) => {
  if (state.stack.at(-1)?.depth === state.depth) state.stack.pop();
  state.depth -= 1;
};

/** Applies one token to the parser state. Each token kind has a single branch. */
const applyToken = (state, token) => {
  if (token[1] !== undefined) openMatch(state, token[1]);
  else if (token[2] !== undefined) recordAllow(state, token);
  else if (token[4] === '{') state.depth += 1;
  else closeBlock(state);
};

const parseRules = (source) => {
  const text = source.replace(/\/\/[^\n]*/g, '');
  const state = { depth: 0, stack: [], matchPaths: [], allows: [] };
  for (const token of text.matchAll(RULE_TOKEN)) applyToken(state, token);
  return { helpers: extractHelpers(text), matchPaths: state.matchPaths, allows: state.allows };
};

const readRules = async (file) => parseRules(await readFile(file, 'utf8'));

// Read before describe(): an async suite callback would register its tests late.
const currentSource = await readFile(CURRENT_RULES, 'utf8');
const current = parseRules(currentSource);
const freeze = await readRules(FREEZE_RULES);

describe('firestore freeze rules', () => {
  test('the helper comparison covers every helper, including those inside the database match', () => {
    assert.match(current.helpers, /function isOwner\(userId\)/);
    assert.match(current.helpers, /function isValidCloudCycle\(data, cycleId\)/);
  });

  test('the shared helper functions match the current rules exactly', () => {
    assert.equal(freeze.helpers, current.helpers);
  });

  test('a changed helper body fails the helper comparison', () => {
    const drifted = currentSource.replace(
      'return isSignedIn() && request.auth.uid == userId;',
      'return isSignedIn();',
    );
    assert.notEqual(drifted, currentSource, 'the mutation must change the source');
    assert.notEqual(parseRules(drifted).helpers, current.helpers);
  });

  test('the same collection paths are declared in the same order', () => {
    assert.deepEqual(freeze.matchPaths, current.matchPaths);
  });

  test('no read rule changes: every path grants the same read conditions as today', () => {
    const readConditions = (rules) => {
      const byPath = new Map();
      for (const allow of rules.allows) {
        if (!allow.ops.includes('read')) continue;
        byPath.set(allow.path, [...(byPath.get(allow.path) ?? []), allow.condition]);
      }
      return byPath;
    };
    assert.deepEqual(
      Object.fromEntries(readConditions(freeze)),
      Object.fromEntries(readConditions(current)),
    );
    assert.ok(readConditions(current).size > 0, 'expected the current rules to declare read rules');
  });

  test('no write, create, update or delete rule grants access in the freeze file', () => {
    const writeGrants = freeze.allows.filter(
      (allow) => allow.ops.some((op) => WRITE_OPS.includes(op)) && allow.condition !== 'false',
    );
    assert.deepEqual(writeGrants, []);
  });

  test('every collection that accepts writes today is explicitly closed in the freeze file', () => {
    const writablePaths = new Set(
      current.allows
        .filter((allow) => allow.ops.some((op) => WRITE_OPS.includes(op)))
        .map((allow) => allow.path),
    );
    const closedPaths = new Set(
      freeze.allows
        .filter((allow) => allow.ops.includes('write') && allow.condition === 'false')
        .map((allow) => allow.path),
    );
    for (const writablePath of writablePaths) {
      assert.ok(closedPaths.has(writablePath), `${writablePath} must deny writes in the freeze file`);
    }
  });
});

describe('firestore freeze rules are not wired into deployment', () => {
  test('firebase.json still deploys only firestore.rules', async () => {
    const firebase = JSON.parse(await readFile(path.join(ROOT, 'firebase.json'), 'utf8'));
    assert.equal(firebase.firestore.rules, 'firestore.rules');
  });

  test('no GitHub workflow or package.json script references the freeze rules', async () => {
    const workflowDir = path.join(ROOT, '.github', 'workflows');
    const files = (await readdir(workflowDir)).map((name) => path.join(workflowDir, name));
    files.push(path.join(ROOT, 'package.json'));
    for (const file of files) {
      const body = await readFile(file, 'utf8');
      assert.doesNotMatch(body, /firestore\.freeze|cutover\/firestore/, path.basename(file));
    }
  });
});
