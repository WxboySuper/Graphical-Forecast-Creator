import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';

const migrationUrl = (name) => new URL(`./feedback/migrations/${name}`, import.meta.url);

const applyMigrationsThrough = async (sqlite, lastFile) => {
  const files = [
    '0001_feedback.sql',
    '0002_admin_feedback_indexes.sql',
    '0003_feedback_inbox_status.sql',
    '0004_feedback_discord_thread.sql',
    '0005_premium_upgrade_survey_category.sql',
  ];
  for (const file of files) {
    sqlite.exec(await readFile(migrationUrl(file), 'utf8'));
    if (file === lastFile) break;
  }
};

const seedRow = (sqlite) => {
  sqlite.prepare(`INSERT INTO feedback (
    id, created_at, uid_hash, email, category, message, page, app_version, build_target, plan, viewport,
    status, handled_at, discord_status, user_agent, discord_thread_id
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    'seed-row-a', 1_700_000_000_000, 'uid-hash', 'opt@example.com', 'idea', 'Keep cloud saves fast', '/account',
    '3.0.0', 'production', 'premium', '1920x1080', 'read', null, 'disabled', 'jest', 'thread-1',
  );
};

const indexNames = (sqlite) => sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'feedback' ORDER BY name").all().map((row) => row.name);

test('0005 preserves existing feedback rows, recreates indexes, and allows premium-upgrade-survey', async () => {
  const sqlite = new DatabaseSync(':memory:');
  await applyMigrationsThrough(sqlite, '0004_feedback_discord_thread.sql');
  seedRow(sqlite);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM feedback').get().count, 1);

  sqlite.exec(await readFile(migrationUrl('0005_premium_upgrade_survey_category.sql'), 'utf8'));

  const row = sqlite.prepare('SELECT * FROM feedback WHERE id = ?').get('seed-row-a');
  assert.equal(row.category, 'idea');
  assert.equal(row.email, 'opt@example.com');
  assert.equal(row.discord_thread_id, 'thread-1');
  assert.deepEqual(
    indexNames(sqlite).filter((name) => !name.startsWith('sqlite_autoindex_')),
    [
      'feedback_category_created_id_idx',
      'feedback_created_id_idx',
      'feedback_status_created_id_idx',
      'feedback_target_created_id_idx',
      'feedback_uid_created_idx',
    ],
  );

  sqlite.prepare(`INSERT INTO feedback (
    id, created_at, uid_hash, email, category, message, page, app_version, build_target, plan, viewport,
    status, handled_at, discord_status, user_agent, discord_thread_id
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    'seed-row-b', 1_700_000_100_000, 'uid-hash-2', null, 'premium-upgrade-survey', 'Wanted more radar layers', '/',
    '3.0.0', 'beta', 'premium', '1280x720', 'new', null, 'disabled', 'jest', null,
  );
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM feedback WHERE category = 'premium-upgrade-survey'").get().count, 1);
});