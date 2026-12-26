/**
 * Uploads a local Firestore export to the production migration snapshot R2 bucket and verifies it (#1913).
 * Dry run by default: nothing contacts Cloudflare without --upload or --delete.
 * Runbook: docs/operations/production-snapshot-upload.md
 *
 * Output is limited to counts, digests and fixed messages. Snapshot contents, email hashes, object keys and
 * Wrangler output (which echoes keys) are never printed, so error messages from parsers are not forwarded either.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { isValidSnapshotManifest } from '../cloudflare/beta-snapshot-manifest.mjs';
import { validateSnapshotIdentity } from '../cloudflare/beta-user-migration.mjs';
import { countSnapshotRecords, isValidUserSnapshot } from './verify-beta-snapshot-manifest.mjs';

export const PRODUCTION_SNAPSHOT_BUCKET = 'gfc-production-firestore-migration-snapshot';
const MANIFEST_KEY = 'manifest.json';
const FULL_SNAPSHOT_KEY = 'full-snapshot.jsonl';
// Holds the export sha256 of whatever this script has started to upload. The Worker does not read it.
export const MARKER_KEY = 'upload-export.sha256';
// Wrangler's `r2 object put` limit.
const MAX_OBJECT_BYTES = 300 * 1024 * 1024;
const CONCURRENCY = 4;

/** An error whose message is fixed text and counts, so it is safe to print. */
export class SnapshotError extends Error {}
const fail = (message) => { throw new SnapshotError(message); };

const sha256File = async (file) => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
};

const describeObject = async (directory, key) => {
  const file = path.join(directory, ...key.split('/'));
  const stat = await fs.lstat(file).catch(() => null);
  if (!stat?.isFile()) fail('A file the export should contain is missing or is not a regular file.');
  if (stat.size === 0 || stat.size > MAX_OBJECT_BYTES) fail('An export file is empty or larger than the 300 MiB Wrangler upload limit.');
  return { key, file, sha256: await sha256File(file) };
};

const parseJsonFile = async (file, message) => {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch { return fail(message); }
};

/** Applies the Worker's own first-login identity checks, so an object it would refuse is never uploaded. */
const checkUserObject = async (object, emailHash) => {
  const snapshot = await parseJsonFile(object.file, 'A per-user file is not valid JSON.');
  if (!isValidUserSnapshot(snapshot, emailHash)) fail('A per-user file does not match the email hash in its name.');
  try { validateSnapshotIdentity(snapshot, snapshot.email); }
  catch { fail('A per-user file has identity fields the Worker would refuse.'); }
};

const checkManifest = (manifest, projectId) => {
  if (!isValidSnapshotManifest(manifest, projectId)) {
    fail('manifest.json is incomplete, has skipped or failed accounts, or is for a different Firebase project.');
  }
  if (manifest.includeEmailCount !== undefined) {
    fail('This export was filtered with --include-emails. Production needs an export of every account.');
  }
};

/** Requires by-email to hold exactly the listed accounts, each one acceptable to the Worker. */
const inspectUsers = async (directory, hashes) => {
  const fileNames = await fs.readdir(path.join(directory, 'by-email')).catch(() => fail('The by-email directory is missing.'));
  const expectedNames = new Set(hashes.map((hash) => `${hash}.json`));
  if (fileNames.length !== expectedNames.size || !fileNames.every((name) => expectedNames.has(name))) {
    fail(`by-email holds ${fileNames.length} files; manifest.json lists ${expectedNames.size} accounts and the names must match.`);
  }
  const users = [];
  for (const hash of [...hashes].sort()) {
    const object = await describeObject(directory, `by-email/${hash}.json`);
    await checkUserObject(object, hash);
    users.push(object);
  }
  return users;
};

const inspectFullSnapshot = async (directory, expectedDocuments) => {
  const full = await describeObject(directory, FULL_SNAPSHOT_KEY);
  const documents = await countSnapshotRecords(full.file).catch(() => fail('full-snapshot.jsonl has a line that is not valid JSON.'));
  if (documents !== expectedDocuments) {
    fail(`full-snapshot.jsonl has ${documents} documents; manifest.json expects ${expectedDocuments}.`);
  }
  return full;
};

/** Verifies the export directory on disk and returns its objects, counts and digests. */
export const inspectSnapshot = async (directory, projectId) => {
  const manifestObject = await describeObject(directory, MANIFEST_KEY);
  const manifest = await parseJsonFile(manifestObject.file, 'manifest.json is not valid JSON.');
  checkManifest(manifest, projectId);
  const users = await inspectUsers(directory, manifest.userSnapshotEmailHashes);
  const full = await inspectFullSnapshot(directory, manifest.fullSnapshotCount);
  const data = [full, ...users];
  const digest = createHash('sha256');
  for (const object of [...data, manifestObject]) digest.update(`${object.sha256}  ${object.key}\n`);
  return { data, manifest: manifestObject, users: users.length, documents: manifest.fullSnapshotCount, fullSha256: full.sha256, sha256: digest.digest('hex') };
};

/** Runs Wrangler's R2 object commands. Its output is read only to recognise a missing key, never printed. */
export const createWranglerStore = ({ wrangler, bucket, cwd }) => {
  const run = async (action, key, extra = []) => {
    try {
      await promisify(execFile)(process.execPath,
        [wrangler, 'r2', 'object', action, `${bucket}/${key}`, '--remote', ...extra],
        { cwd, maxBuffer: 16 * 1024 * 1024 });
      return true;
    } catch (error) {
      if (action === 'get' && `${error.stdout}${error.stderr}`.includes('The specified key does not exist')) return false;
      return fail(`Wrangler "r2 object ${action}" failed. Check "wrangler whoami", CLOUDFLARE_ACCOUNT_ID and the bucket, then rerun.`);
    }
  };
  return {
    /** Downloads to `file`; false when the object does not exist. */
    get: (key, file) => run('get', key, ['--file', file]),
    put: (key, file) => run('put', key, ['--file', file]),
    remove: (key) => run('delete', key),
  };
};

/** Runs `work` over the items a few at a time, letting a started group finish before reporting a failure. */
const inGroups = async (items, work) => {
  for (let offset = 0; offset < items.length; offset += CONCURRENCY) {
    const results = await Promise.allSettled(items.slice(offset, offset + CONCURRENCY).map(work));
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
};

/** Runs `work` with a private directory for downloaded objects, removed afterwards. */
const withDownloads = async (work) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gfc-snapshot-verify-'));
  let count = 0;
  try { return await work(() => path.join(directory, String(count += 1))); }
  finally { await fs.rm(directory, { recursive: true, force: true }); }
};

const putAndVerify = async (store, object, nextPath) => {
  await store.put(object.key, object.file);
  const copy = nextPath();
  if (!await store.get(object.key, copy) || await sha256File(copy) !== object.sha256) {
    fail('An uploaded object does not read back with the same sha256. manifest.json is not published.');
  }
  await fs.rm(copy);
};

/** The export sha256 recorded in the bucket, or null when this script has nothing there. */
const readMarker = async (store, nextPath) => {
  const copy = nextPath();
  return await store.get(MARKER_KEY, copy) ? fs.readFile(copy, 'utf8') : null;
};

/** Records which export is being uploaded before any user data goes up, and refuses to mix two exports. */
const claimBucket = async (snapshot, store, nextPath) => {
  const marker = await readMarker(store, nextPath);
  if (marker === snapshot.sha256) return;
  if (marker !== null) fail('The bucket holds part of a different export. Nothing was uploaded. Undo that export first.');
  const file = nextPath();
  await fs.writeFile(file, snapshot.sha256, { mode: 0o600 });
  await putAndVerify(store, { key: MARKER_KEY, file, sha256: await sha256File(file) }, nextPath);
};

/** Uploads data first and manifest.json last, reading every object back. */
export const uploadSnapshot = async (snapshot, store) => withDownloads(async (nextPath) => {
  if (await store.get(MANIFEST_KEY, nextPath())) {
    fail('The bucket already has a manifest.json. Nothing was uploaded. See the undo step in the runbook.');
  }
  await claimBucket(snapshot, store, nextPath);
  await inGroups(snapshot.data, (object) => putAndVerify(store, object, nextPath));
  try {
    await putAndVerify(store, snapshot.manifest, nextPath);
  } catch (error) {
    await store.remove(MANIFEST_KEY);
    throw error;
  }
});

/**
 * Removes this export's objects: manifest.json first so imports stop before any data disappears, and the marker
 * last so an interrupted delete can be rerun.
 */
export const deleteSnapshot = async (snapshot, store) => withDownloads(async (nextPath) => {
  if (await readMarker(store, nextPath) !== snapshot.sha256) {
    fail('The bucket does not record this export as the one uploaded. Nothing was deleted.');
  }
  await store.remove(MANIFEST_KEY);
  await inGroups(snapshot.data, (object) => store.remove(object.key));
  await store.remove(MARKER_KEY);
});

const OPTIONS = {
  snapshot: { type: 'string' },
  project: { type: 'string' },
  'expected-sha256': { type: 'string' },
  wrangler: { type: 'string' },
  upload: { type: 'boolean', default: false },
  delete: { type: 'boolean', default: false },
};
const USAGE = 'Usage: upload-production-snapshot.mjs --snapshot <export-directory> --project <firebase-project-id> '
  + '[--upload | --delete] [--expected-sha256 <digest> --wrangler <wrangler.js>]';

const parseOptions = (argv) => {
  try { return parseArgs({ args: argv, options: OPTIONS }).values; }
  catch { return fail(USAGE); }
};

const readOptions = (argv) => {
  const values = parseOptions(argv);
  if ([values.snapshot, values.project].includes(undefined)) fail(USAGE);
  const actions = [values.upload, values.delete].filter(Boolean).length;
  if (actions > 1) fail(USAGE);
  if (actions === 1 && [values['expected-sha256'], values.wrangler].includes(undefined)) {
    fail('--upload and --delete need --expected-sha256 (from the dry run) and --wrangler.');
  }
  return values;
};

export const main = async (argv, { log = console.log, createStore = createWranglerStore } = {}) => {
  const options = readOptions(argv);
  const snapshot = await inspectSnapshot(path.resolve(options.snapshot), options.project);
  log(`Accounts: ${snapshot.users}`);
  log(`Documents in full-snapshot.jsonl: ${snapshot.documents}`);
  log(`full-snapshot.jsonl sha256: ${snapshot.fullSha256}`);
  log(`Export sha256 (every file): ${snapshot.sha256}`);
  const expected = options['expected-sha256'];
  if (expected && expected.toLowerCase() !== snapshot.sha256) fail('Export sha256 does not match --expected-sha256. Nothing was changed.');
  if (!options.upload && !options.delete) {
    log('Dry run: local checks passed. Nothing was sent to Cloudflare.');
    return;
  }

  // Wrangler runs from an empty directory so it cannot pick up a config or .env file from the current one.
  await withDownloads(async (nextPath) => {
    const store = createStore({ wrangler: path.resolve(options.wrangler), bucket: PRODUCTION_SNAPSHOT_BUCKET, cwd: path.dirname(nextPath()) });
    if (options.upload) {
      await uploadSnapshot(snapshot, store);
      log(`Uploaded and verified ${snapshot.data.length + 1} export objects in ${PRODUCTION_SNAPSHOT_BUCKET}.`);
    } else {
      await deleteSnapshot(snapshot, store);
      log(`Deleted this export's ${snapshot.data.length + 1} object keys from ${PRODUCTION_SNAPSHOT_BUCKET}.`);
    }
  });
};

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  main(process.argv.slice(2)).catch((error) => {
    // Unexpected errors can carry paths, keys or file contents, so only their code is shown.
    console.error(error instanceof SnapshotError ? error.message : `Unexpected error (${error?.code || error?.name || 'unknown'}).`);
    process.exitCode = 1;
  });
}
