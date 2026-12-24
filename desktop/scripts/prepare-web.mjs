// Usage: node scripts/prepare-web.mjs <web build dir> <stable|beta> <web ref> [web version] [app origin] [auth hosts] [firebase|clerk-d1]
// Copies a built GFC web app into desktop/web and records which channel and web source it came from.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [buildDir, channel, webRef, webVersion = 'unknown', appOrigin = 'https://app.gfcweather.com', authHostsArg = '', authBackend = 'firebase'] = process.argv.slice(2);
if (!buildDir || !['stable', 'beta'].includes(channel) || !webRef) {
  console.error('Usage: node scripts/prepare-web.mjs <web build dir> <stable|beta> <web ref> [web version] [app origin] [auth hosts] [firebase|clerk-d1]');
  process.exit(1);
}
if (!fs.existsSync(path.join(buildDir, 'index.html'))) {
  console.error(`No index.html in ${buildDir}. Build the web app first.`);
  process.exit(1);
}

if (!['firebase', 'clerk-d1'].includes(authBackend)) {
  console.error(`The auth backend must be firebase or clerk-d1, got "${authBackend}".`);
  process.exit(1);
}

let origin;
try {
  origin = new URL(appOrigin);
} catch {
  origin = null;
}
if (!origin || origin.protocol !== 'https:') {
  console.error(`The app origin must be an https URL, got "${appOrigin}".`);
  process.exit(1);
}
const authHosts = authHostsArg.split(',').map((host) => host.trim().toLowerCase()).filter(Boolean);
const invalidHost = authHosts.find((host) => !/^[a-z0-9.-]+$/.test(host));
if (invalidHost) {
  console.error(`The auth host must be a bare hostname, got "${invalidHost}".`);
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'web');
const source = path.resolve(buildDir);
if (source === target || source.startsWith(`${target}${path.sep}`) || target.startsWith(`${source}${path.sep}`)) {
  console.error(`Refusing to prepare web: ${source} overlaps ${target}.`);
  process.exit(1);
}
const infoFile = path.join(root, 'build-info.json');
fs.rmSync(infoFile, { force: true });
fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(source, target, { recursive: true });
fs.writeFileSync(infoFile, `${JSON.stringify({ channel, webRef, webVersion, appOrigin: origin.origin, authHosts, clerk: authBackend === 'clerk-d1' })}\n`);
console.log(`Prepared ${target} for the ${channel} channel from ${webRef}.`);
