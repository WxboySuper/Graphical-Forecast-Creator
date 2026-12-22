'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_SIZE = Object.freeze({ width: 1440, height: 900 });
const MIN_SIZE = Object.freeze({ width: 960, height: 600 });

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

const TITLE_BAR_HEIGHT = 40;

/** Returns the display whose work area shows the window's title bar, or null when none does. */
const findDisplay = (bounds, displays) =>
  displays.find(({ workArea }) => {
    const overlapX = Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x);
    const titleBarOverlap =
      Math.min(bounds.y + TITLE_BAR_HEIGHT, workArea.y + workArea.height) - Math.max(bounds.y, workArea.y);
    return overlapX >= 200 && titleBarOverlap >= 30;
  }) || null;

const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));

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
  const display = findDisplay(bounds, displays);
  if (!display) return fallback;
  // A window saved on a bigger display must still fit the one it comes back on.
  const { workArea } = display;
  const width = Math.min(bounds.width, workArea.width);
  const height = Math.min(bounds.height, workArea.height);
  return {
    x: clamp(bounds.x, workArea.x, workArea.x + workArea.width - width),
    y: clamp(bounds.y, workArea.y, workArea.y + workArea.height - height),
    width,
    height,
    maximized: saved.maximized === true,
  };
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
