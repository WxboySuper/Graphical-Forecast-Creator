'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Without these files electron-builder ships Electron's own logo in the Store package.
const ICONS = {
  'StoreLogo.png': [50, 50],
  'Square44x44Logo.png': [44, 44],
  'Square44x44Logo.targetsize-44_altform-unplated.png': [44, 44],
  'Square150x150Logo.png': [150, 150],
  'Wide310x150Logo.png': [310, 150],
};

test('the Store package has its own GFC icons at the sizes Windows asks for', () => {
  for (const [name, size] of Object.entries(ICONS)) {
    const png = fs.readFileSync(path.join(__dirname, '..', 'build', 'appx', name));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], size, name);
  }
});
