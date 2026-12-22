'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DEFAULT_SIZE, MIN_SIZE, readState, restoreState, writeState } = require('../src/window-state.cjs');

const display = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } };

test('restores saved bounds that are on a display', () => {
  const state = restoreState({ x: 100, y: 80, width: 1200, height: 800, maximized: true }, [display]);
  assert.deepEqual(state, { x: 100, y: 80, width: 1200, height: 800, maximized: true });
});

test('falls back to the default size when the display is gone', () => {
  const state = restoreState({ x: 4000, y: 100, width: 1200, height: 800 }, [display]);
  assert.deepEqual(state, { ...DEFAULT_SIZE, maximized: false });
});

test('falls back for missing or broken state', () => {
  assert.deepEqual(restoreState(null, [display]), { ...DEFAULT_SIZE, maximized: false });
  assert.deepEqual(restoreState({ x: 'a', y: 0, width: 1, height: 1 }, [display]), { ...DEFAULT_SIZE, maximized: false });
});

test('never restores a window smaller than the minimum size', () => {
  const state = restoreState({ x: 0, y: 0, width: 300, height: 200 }, [display]);
  assert.equal(state.width, MIN_SIZE.width);
  assert.equal(state.height, MIN_SIZE.height);
});

test('pulls a window that sits above the display back down', () => {
  for (const y of [-20, -700]) {
    const state = restoreState({ x: 100, y, width: 1200, height: 800 }, [display]);
    assert.deepEqual(state, { x: 100, y: 0, width: 1200, height: 800, maximized: false });
  }
});

test('resets a window left on a display that is gone', () => {
  const left = restoreState({ x: -1500, y: 100, width: 1200, height: 800 }, [display]);
  assert.deepEqual(left, { ...DEFAULT_SIZE, maximized: false });
});

test('pulls a window that hangs off the bottom back onto the display', () => {
  const state = restoreState({ x: 100, y: 900, width: 1200, height: 800 }, [display]);
  assert.equal(state.y, 1040 - 800);
  assert.equal(state.height, 800);
});

test('shrinks a window saved on a larger display to fit the one it returns on', () => {
  const small = { workArea: { x: 0, y: 0, width: 1366, height: 728 } };
  const state = restoreState({ x: 0, y: 0, width: 2400, height: 1300 }, [small]);
  assert.equal(state.width, 1366);
  assert.equal(state.height, 728);
});

test('keeps a window on a secondary display at negative coordinates', () => {
  const left = { workArea: { x: -1920, y: 0, width: 1920, height: 1040 } };
  const state = restoreState({ x: -1800, y: 100, width: 1200, height: 800, maximized: false }, [display, left]);
  assert.deepEqual(state, { x: -1800, y: 100, width: 1200, height: 800, maximized: false });
});

test('writes state to a new folder and reads it back; bad files read as null', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gfc-window-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'nested', 'window-state.json');
  assert.equal(readState(file), null);
  writeState(file, { x: 1, y: 2, width: 3, height: 4, maximized: false });
  assert.deepEqual(readState(file), { x: 1, y: 2, width: 3, height: 4, maximized: false });
  fs.writeFileSync(file, '{"x":');
  assert.equal(readState(file), null);
});

test('caps the default size to a small screen', () => {
  const small = { workArea: { x: 0, y: 0, width: 1366, height: 728 } };
  assert.deepEqual(restoreState(null, [small]), { width: 1366, height: 728, maximized: false });
});
