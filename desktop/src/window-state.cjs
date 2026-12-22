'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_SIZE = Object.freeze({ width: 1440, height: 900 });
const MIN_SIZE = Object.freeze({ width: 960, height: 600 });

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

/** How much of a saved window must overlap a display for it to count as still being on that display. */
const MIN_OVERLAP = Object.freeze({ x: 200, y: 100 });

/** Returns the display the saved window still overlaps, or null when its display is gone. */
const findDisplay = (bounds, displays) =>
  displays.find(({ workArea }) => {
    const overlapX = Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x);
    const overlapY = Math.min(bounds.y + bounds.height, workArea.y + workArea.height) - Math.max(bounds.y, workArea.y);
    return overlapX >= MIN_OVERLAP.x && overlapY >= MIN_OVERLAP.y;
  }) || null;

const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));

/** Turns saved state into window options. Falls back to the default size when the saved position is gone. */
const restoreState = (saved, displays) => {
  // The default size is capped too, for screens smaller than it. The first display is used; the OS centres the window.
  const area = displays[0]?.workArea;
  const fallback = {
    width: Math.min(DEFAULT_SIZE.width, area?.width ?? DEFAULT_SIZE.width),
    height: Math.min(DEFAULT_SIZE.height, area?.height ?? DEFAULT_SIZE.height),
    maximized: false,
  };
  if (!saved || ![saved.x, saved.y, saved.width, saved.height].every(isNumber)) return fallback;
  const bounds = {
    x: Math.round(saved.x),
    y: Math.round(saved.y),
    width: Math.max(MIN_SIZE.width, Math.round(saved.width)),
    height: Math.max(MIN_SIZE.height, Math.round(saved.height)),
  };
  const display = findDisplay(bounds, displays);
  if (!display) return fallback;
  // Pull the whole window inside that display, so the title bar is always reachable and the size fits.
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
