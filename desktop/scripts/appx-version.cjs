'use strict';

const fs = require('node:fs');

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/;

/**
 * Store package version for an app version. The Store needs `a.b.c.0` and a higher number for every update,
 * but every `3.0.0-beta.N` would otherwise become `3.0.0.0`. The third part is patch * 1000 plus the beta
 * number, and a final release takes 999 so it sorts above its own betas.
 */
const storeVersion = (version) => {
  const match = VERSION.exec(version);
  if (!match) throw new Error(`Cannot make a Store version from ${version}`);
  const [, major, minor, patch, beta] = match;
  if (beta !== undefined && (Number(beta) < 1 || Number(beta) > 998)) {
    throw new Error(`Beta number must be 1-998 for a Store version: ${version}`);
  }
  const parts = [Number(major), Number(minor), Number(patch) * 1000 + Number(beta ?? 999)];
  if (parts.some((part) => part > 65535)) throw new Error(`Store version parts stop at 65535: ${version}`);
  return `${parts.join('.')}.0`;
};

/** Rewrites only the Identity element's Version, leaving the XML declaration and OS versions alone. */
const setManifestVersion = (manifest, version) => {
  const identity = /(<Identity\b[^>]*?\sVersion=")[^"]*(")/;
  if (!identity.test(manifest)) throw new Error('No Identity version in the appx manifest');
  return manifest.replace(identity, `$1${version}$2`);
};

/** electron-builder hook (`appxManifestCreated`). */
const appxManifestCreated = async (manifestPath) => {
  const { version } = require('../package.json');
  const appVersion = process.env.GFC_APPX_VERSION || version;
  const manifest = fs.readFileSync(manifestPath, 'utf8');
  fs.writeFileSync(manifestPath, setManifestVersion(manifest, storeVersion(appVersion)));
};

module.exports = appxManifestCreated;
module.exports.default = appxManifestCreated;
module.exports.storeVersion = storeVersion;
module.exports.setManifestVersion = setManifestVersion;
