'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_SIZE = Object.freeze({ width: 1440, height: 900 });
const MIN_SIZE = Object.freeze({ width: 960, height: 600 });

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

/** Checks that the rectangle shares enough area with at least one display that the title bar stays reachable. */
const isOnSomeDisplay = (bounds, displays) =>
  displays.some(({ workArea }) => {
    const overlapX = Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x);
    const overlapY = Math.min(bounds.y + bounds.height, workArea.y + workArea.height) - Math.max(bounds.y, workArea.y);
    return overlapX >= 200 && overlapY >= 100;
  });

/** Turns saved state into window options. Falls back to the default size when the saved position is gone. */
const restoreState = (saved, displays) => {
  const fallback = { ...DEFAULT_SIZE, maximized: false };
  if (!saved || ![saved.x, saved.y, saved.width, saved.height].every(isNumber)) return fallback;
  const bounds = {
    x: Math.round(saved.x),
    y: Math.round(saved.y),
    width: Math.max(MIN_SIZE.width, Math.round(saved.width)),
    height: Math.max(MIN_SIZE.height, Math.round(saved.height)),
  };
  if (!isOnSomeDisplay(bounds, displays)) return fallback;
  return { ...bounds, maximized: saved.maximized === true };
};

const readState = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

const writeState = (file, state) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state));
};

module.exports = { DEFAULT_SIZE, MIN_SIZE, readState, restoreState, writeState };
