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
  'Square44x44Logo.targetsize-16_altform-unplated.png': [16, 16],
  'Square44x44Logo.targetsize-24_altform-unplated.png': [24, 24],
  'Square44x44Logo.targetsize-32_altform-unplated.png': [32, 32],
  'Square44x44Logo.targetsize-48_altform-unplated.png': [48, 48],
  'Square44x44Logo.targetsize-256_altform-unplated.png': [256, 256],
  'Square150x150Logo.png': [150, 150],
  'Wide310x150Logo.png': [310, 150],
};

test('the Store package has its own GFC icons at the sizes Windows asks for', () => {
  for (const [name, size] of Object.entries(ICONS)) {
    const png = fs.readFileSync(path.join(__dirname, '..', 'build', 'appx', name));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${name} is not a PNG`);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], size, name);
  }
});
