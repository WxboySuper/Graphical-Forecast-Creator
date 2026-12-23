-- Identities of deleted accounts (`email:<sha256>` or `uid:<legacy uid>`), so a retained migration snapshot is never imported again.
CREATE TABLE IF NOT EXISTS deleted_snapshots (
  snapshot_key TEXT PRIMARY KEY,
  deleted_at TEXT NOT NULL
);
