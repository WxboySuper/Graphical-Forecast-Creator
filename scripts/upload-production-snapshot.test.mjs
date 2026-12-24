import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseJsonc } from '../cloudflare/jsonc-test-helper.mjs';
import {
  createWranglerStore, inspectSnapshot, main, MARKER_KEY, PRODUCTION_SNAPSHOT_BUCKET, SnapshotError,
} from './upload-production-snapshot.mjs';

// Synthetic accounts only. No test here contacts Cloudflare: the bucket is an in-memory map.
const PROJECT = 'synthetic-project';
const EMAILS = ['one@example.invalid', 'two@example.invalid'];
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const userKey = (email) => `by-email/${sha256(email)}.json`;

async function writeExport(t, { manifest = {}, users = {} } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gfc-upload-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.mkdir(path.join(directory, 'by-email'));
  for (const [index, email] of EMAILS.entries()) {
    const uid = `synthetic-${index}`;
    await fs.writeFile(path.join(directory, userKey(email)), JSON.stringify({ uid, email, userProfile: { email }, ...users[email] }));
  }
  await fs.writeFile(path.join(directory, 'full-snapshot.jsonl'), '{"path":"a/1"}\n{"path":"a/2"}\n');
  await fs.writeFile(path.join(directory, 'manifest.json'), JSON.stringify({
    projectId: PROJECT, fullSnapshotCount: 2, userSnapshotCount: 2, userSnapshotEmailHashes: EMAILS.map(sha256),
    skippedNoEmailCount: 0, accountFailures: [], malformedLegacyCycleCount: 0, complete: true, ...manifest,
  }));
  return directory;
}

function fakeBucket({ corrupt } = {}) {
  const objects = new Map();
  const calls = [];
  const store = {
    async get(key, file) {
      calls.push(`get ${key}`);
      if (!objects.has(key)) return false;
      await fs.writeFile(file, key === corrupt ? 'corrupted' : objects.get(key));
      return true;
    },
    async put(key, file) { calls.push(`put ${key}`); objects.set(key, await fs.readFile(file)); },
    async remove(key) { calls.push(`remove ${key}`); objects.delete(key); },
  };
  return { objects, calls, createStore: () => store };
}

async function run(directory, flags = [], bucket = fakeBucket()) {
  const lines = [];
  await main(['--snapshot', directory, '--project', PROJECT, ...flags], { log: (line) => lines.push(line), createStore: bucket.createStore });
  return lines.join('\n');
}

const changeFlags = async (directory, action) => [
  action, '--wrangler', 'unused.js', '--expected-sha256', (await inspectSnapshot(directory, PROJECT)).sha256,
];

const assertNoUserData = (text) => {
  for (const email of EMAILS) assert.ok(!text.includes(email) && !text.includes(sha256(email)), 'printed user data');
  assert.doesNotMatch(text, /synthetic-[01]/);
};

test('dry run is the default, reports counts and sha256, and never touches the bucket', async (t) => {
  const bucket = fakeBucket();
  const output = await run(await writeExport(t), [], bucket);
  assert.match(output, /Accounts: 2\nDocuments in full-snapshot.jsonl: 2\n/);
  assert.match(output, /Export sha256 \(every file\): [a-f0-9]{64}/);
  assert.match(output, /Dry run/);
  assert.deepEqual(bucket.calls, []);
  assertNoUserData(output);
});

test('refuses incomplete, wrong-project, filtered and miscounted exports', async (t) => {
  for (const manifest of [{ complete: false }, { projectId: 'other' }, { includeEmailCount: 2 }, { fullSnapshotCount: 3 }]) {
    await assert.rejects(run(await writeExport(t, { manifest })), SnapshotError);
  }
});

test('refuses extra or missing per-user files and identities the Worker would refuse, without naming them', async (t) => {
  const extra = await writeExport(t);
  await fs.writeFile(path.join(extra, userKey('three@example.invalid')), '{}');
  const missing = await writeExport(t);
  await fs.rm(path.join(missing, userKey(EMAILS[0])));
  const wrongEmail = await writeExport(t, { users: { [EMAILS[0]]: { email: EMAILS[1] } } });
  const wrongUid = await writeExport(t, { users: { [EMAILS[0]]: { userMetrics: { uid: 'synthetic-1' } } } });
  const notJson = await writeExport(t);
  await fs.writeFile(path.join(notJson, userKey(EMAILS[0])), EMAILS[0]);
  for (const directory of [extra, missing, wrongEmail, wrongUid, notJson]) {
    await assert.rejects(run(directory), (error) => {
      assert.ok(error instanceof SnapshotError);
      assertNoUserData(error.message);
      return true;
    });
  }
});

test('--upload and --delete require the dry-run digest, and a changed export is refused', async (t) => {
  const directory = await writeExport(t);
  const bucket = fakeBucket();
  for (const action of ['--upload', '--delete']) {
    await assert.rejects(run(directory, [action, '--wrangler', 'unused.js'], bucket), /expected-sha256/);
  }
  const flags = await changeFlags(directory, '--upload');
  await fs.appendFile(path.join(directory, userKey(EMAILS[0])), '\n');
  await assert.rejects(run(directory, flags, bucket), /does not match --expected-sha256/);
  assert.deepEqual(bucket.calls, []);
});

test('upload publishes manifest.json last, after every other object is read back', async (t) => {
  const directory = await writeExport(t);
  const bucket = fakeBucket();
  const output = await run(directory, await changeFlags(directory, '--upload'), bucket);
  assert.equal(bucket.objects.size, 5);
  // The export is recorded before any user data goes up.
  assert.equal(bucket.calls.find((call) => call.startsWith('put ')), `put ${MARKER_KEY}`);
  assert.deepEqual(bucket.calls.slice(-2), ['put manifest.json', 'get manifest.json']);
  assert.equal(bucket.calls.filter((call) => call.startsWith('get ')).length, 7);
  assert.match(output, /Uploaded and verified 4 export objects/);
  assertNoUserData(output);
});

test('upload refuses a bucket that already has a manifest', async (t) => {
  const directory = await writeExport(t);
  const bucket = fakeBucket();
  bucket.objects.set('manifest.json', 'earlier export');
  await assert.rejects(run(directory, await changeFlags(directory, '--upload'), bucket), /already has a manifest/);
  assert.deepEqual(bucket.calls, ['get manifest.json']);
});

test('a read-back mismatch leaves no manifest.json behind', async (t) => {
  for (const corrupt of ['full-snapshot.jsonl', userKey(EMAILS[1]), 'manifest.json']) {
    const directory = await writeExport(t);
    const bucket = fakeBucket({ corrupt });
    // The pre-upload existence check reads nothing back, so corrupting manifest.json only affects its verification.
    await assert.rejects(run(directory, await changeFlags(directory, '--upload'), bucket), /same sha256/);
    assert.ok(!bucket.objects.has('manifest.json'), corrupt);
  }
});

test('--delete removes manifest.json first, the marker last, and leaves other keys', async (t) => {
  const directory = await writeExport(t);
  const bucket = fakeBucket();
  await run(directory, await changeFlags(directory, '--upload'), bucket);
  bucket.objects.set('d1-backups/keep.sql', 'backup');
  bucket.calls.length = 0;
  await run(directory, await changeFlags(directory, '--delete'), bucket);
  assert.equal(bucket.calls[1], 'remove manifest.json');
  assert.equal(bucket.calls.at(-1), `remove ${MARKER_KEY}`);
  assert.deepEqual([...bucket.objects.keys()], ['d1-backups/keep.sql']);
});

test('another export with an identical manifest.json can neither be deleted nor mixed in', async (t) => {
  const older = await writeExport(t);
  const newer = await writeExport(t, { users: { [EMAILS[0]]: { userSettings: { theme: 'dark' } } } });
  const bucket = fakeBucket();
  await run(newer, await changeFlags(newer, '--upload'), bucket);
  const before = [...bucket.objects.keys()];
  await assert.rejects(run(older, await changeFlags(older, '--delete'), bucket), /Nothing was deleted/);
  assert.deepEqual([...bucket.objects.keys()], before);

  // An upload that stopped before manifest.json still blocks a different export, and the same one can resume.
  bucket.objects.delete('manifest.json');
  bucket.calls.length = 0;
  await assert.rejects(run(older, await changeFlags(older, '--upload'), bucket), /different export/);
  assert.ok(!bucket.calls.some((call) => call.startsWith('put ')));
  await run(newer, await changeFlags(newer, '--upload'), bucket);
  assert.ok(bucket.objects.has('manifest.json'));
});

test('Wrangler output, which echoes object keys, is never passed through', async (t) => {
  const directory = await writeExport(t);
  const wrangler = path.join(directory, 'fake-wrangler.mjs');
  await fs.writeFile(wrangler, `
    const key = process.argv[5];
    console.error(key.includes('absent') ? 'The specified key does not exist.' : 'failed for ' + key);
    process.exit(1);
  `);
  const store = createWranglerStore({ wrangler, bucket: 'synthetic-bucket', cwd: directory });
  assert.equal(await store.get('absent', path.join(directory, 'out')), false);
  for (const action of [() => store.get(userKey(EMAILS[0]), 'out'), () => store.put(userKey(EMAILS[0]), 'in'), () => store.remove(userKey(EMAILS[0]))]) {
    await assert.rejects(action(), (error) => {
      assert.ok(error instanceof SnapshotError);
      assertNoUserData(error.message);
      return true;
    });
  }
});

test('the upload target is the bucket the production Worker reads', async () => {
  const config = parseJsonc(await fs.readFile(new URL('../cloudflare/wrangler.production.clerk-d1.jsonc', import.meta.url), 'utf8'));
  const binding = config.r2_buckets.find((entry) => entry.binding === 'FIRESTORE_SNAPSHOT');
  assert.equal(PRODUCTION_SNAPSHOT_BUCKET, binding.bucket_name);
});
