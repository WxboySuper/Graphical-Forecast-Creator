import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';

const migrationUrl = (name) => new URL(`./telemetry/migrations/${name}`, import.meta.url);

// Builds the database the production Worker has today: 0001 applied, then real live rows.
async function seededBeforeMigration() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(await readFile(migrationUrl('0001_telemetry.sql'), 'utf8'));
  const insertDedupe = sqlite.prepare('INSERT OR IGNORE INTO telemetry_dedupe (kind, day, hash) VALUES (?, ?, ?)');
  for (const [kind, day, hash] of [
    ['visit', '2026-12-25', 'old-visit-a'],
    ['visit', '2026-12-25', 'old-visit-b'],
    ['active', '2026-12-25', 'old-active-a'],
    ['visit', '2026-12-26', 'day-before-visit'],
    ['visit', '2026-12-27', 'today-visit-a'],
    ['visit', '2026-12-27', 'today-visit-b'],
    ['active', '2026-12-27', 'today-active-a'],
  ]) insertDedupe.run(kind, day, hash);
  return sqlite;
}

const counts = (sqlite) => sqlite.prepare('SELECT kind, day, count FROM telemetry_daily_counts ORDER BY kind, day').all()
  .map((row) => `${row.kind}|${row.day}|${row.count}`);
const dedupeRows = (sqlite) => sqlite.prepare('SELECT kind, day, hash FROM telemetry_dedupe ORDER BY kind, day, hash').all()
  .map((row) => `${row.kind}|${row.day}|${row.hash}`);
const schemaNames = (sqlite, type) => sqlite.prepare('SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE \'sqlite_%\' ORDER BY name').all(type).map((row) => row.name);

const liveCountsBefore = [
  'active|2026-12-25|1',
  'active|2026-12-27|1',
  'visit|2026-12-25|2',
  'visit|2026-12-26|1',
  'visit|2026-12-27|2',
];

test('0002 keeps every existing live count, dedupe hash, index and trigger', async () => {
  const sqlite = await seededBeforeMigration();
  assert.deepEqual(counts(sqlite), liveCountsBefore);
  const dedupeBefore = dedupeRows(sqlite);

  sqlite.exec(await readFile(migrationUrl('0002_beta_channel_kinds.sql'), 'utf8'));

  assert.deepEqual(counts(sqlite), liveCountsBefore, 'the copy must not double-count through the trigger');
  assert.deepEqual(dedupeRows(sqlite), dedupeBefore);
  assert.deepEqual(schemaNames(sqlite, 'index'), ['telemetry_dedupe_day_idx']);
  assert.deepEqual(schemaNames(sqlite, 'trigger'), ['telemetry_dedupe_counts_after_insert']);
  assert.deepEqual(schemaNames(sqlite, 'table').sort(), ['telemetry_daily_counts', 'telemetry_dedupe']);
});

test('after 0002 the live Worker still counts and dedupes today\'s visitors', async () => {
  const sqlite = await seededBeforeMigration();
  sqlite.exec(await readFile(migrationUrl('0002_beta_channel_kinds.sql'), 'utf8'));
  const insert = sqlite.prepare('INSERT OR IGNORE INTO telemetry_dedupe (kind, day, hash) VALUES (?, ?, ?)');

  assert.equal(insert.run('visit', '2026-12-27', 'today-visit-a').changes, 0, 'an already-counted visitor is not counted twice');
  assert.equal(insert.run('visit', '2026-12-27', 'new-visitor').changes, 1);
  assert.equal(insert.run('active', '2026-12-27', 'new-active').changes, 1);

  assert.equal(sqlite.prepare("SELECT count FROM telemetry_daily_counts WHERE kind = 'visit' AND day = '2026-12-27'").get().count, 3);
  assert.equal(sqlite.prepare("SELECT count FROM telemetry_daily_counts WHERE kind = 'active' AND day = '2026-12-27'").get().count, 2);
});

test('after 0002 beta kinds count separately and unknown kinds are still rejected', async () => {
  const sqlite = await seededBeforeMigration();
  sqlite.exec(await readFile(migrationUrl('0002_beta_channel_kinds.sql'), 'utf8'));
  const insert = sqlite.prepare('INSERT OR IGNORE INTO telemetry_dedupe (kind, day, hash) VALUES (?, ?, ?)');

  insert.run('beta_visit', '2026-12-27', 'beta-visitor');
  insert.run('beta_visit', '2026-12-27', 'beta-visitor-2');
  insert.run('beta_active', '2026-12-27', 'beta-active');
  assert.equal(sqlite.prepare("SELECT count FROM telemetry_daily_counts WHERE kind = 'beta_visit' AND day = '2026-12-27'").get().count, 2);
  assert.equal(sqlite.prepare("SELECT count FROM telemetry_daily_counts WHERE kind = 'visit' AND day = '2026-12-27'").get().count, 2);
  assert.equal(sqlite.prepare("SELECT count FROM telemetry_daily_counts WHERE kind = 'beta_active' AND day = '2026-12-27'").get().count, 1);

  // The Worker's INSERT OR IGNORE would hide this error, so check the rejection with a plain INSERT.
  assert.throws(() => sqlite.prepare('INSERT INTO telemetry_dedupe (kind, day, hash) VALUES (?, ?, ?)').run('preview_visit', '2026-12-27', 'x'), /CHECK constraint failed/);
  assert.throws(() => sqlite.prepare('INSERT INTO telemetry_daily_counts (kind, day, count) VALUES (?, ?, ?)').run('preview_active', '2026-12-27', 1), /CHECK constraint failed/);
});

test('before 0002 a beta ping is silently not counted, so the Worker must not run ahead of the migration', async () => {
  // The Worker uses INSERT OR IGNORE, which turns the CHECK failure into zero changes. The ping still
  // gets a 204, so nothing errors and the beta visit is lost. Live rows are unaffected.
  const sqlite = await seededBeforeMigration();
  const result = sqlite.prepare('INSERT OR IGNORE INTO telemetry_dedupe (kind, day, hash) VALUES (?, ?, ?)').run('beta_visit', '2026-12-27', 'early');
  assert.equal(result.changes, 0);
  assert.deepEqual(counts(sqlite), liveCountsBefore);
});

test('0002 applies cleanly to an empty database and the count trigger still works after it', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(await readFile(migrationUrl('0001_telemetry.sql'), 'utf8'));
  sqlite.exec(await readFile(migrationUrl('0002_beta_channel_kinds.sql'), 'utf8'));
  sqlite.prepare('INSERT INTO telemetry_dedupe (kind, day, hash) VALUES (?, ?, ?)').run('beta_active', '2026-12-27', 'only');
  assert.deepEqual(counts(sqlite), ['beta_active|2026-12-27|1']);
});
