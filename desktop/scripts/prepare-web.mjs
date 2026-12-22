// Usage: node scripts/prepare-web.mjs <web build dir> <stable|beta> <web ref> [web version]
// Copies a built GFC web app into desktop/web and records which channel and web source it came from.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [buildDir, channel, webRef, webVersion = 'unknown'] = process.argv.slice(2);
if (!buildDir || !['stable', 'beta'].includes(channel) || !webRef) {
  console.error('Usage: node scripts/prepare-web.mjs <web build dir> <stable|beta> <web ref> [web version]');
  process.exit(1);
}
if (!fs.existsSync(path.join(buildDir, 'index.html'))) {
  console.error(`No index.html in ${buildDir}. Build the web app first.`);
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'web');
fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(buildDir, target, { recursive: true });
fs.writeFileSync(path.join(root, 'build-info.json'), `${JSON.stringify({ channel, webRef, webVersion })}\n`);
console.log(`Prepared ${target} for the ${channel} channel from ${webRef}.`);
