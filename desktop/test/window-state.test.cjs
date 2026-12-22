'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { DEFAULT_SIZE, restoreState } = require('../src/window-state.cjs');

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
  assert.equal(state.width, 960);
  assert.equal(state.height, 600);
});
