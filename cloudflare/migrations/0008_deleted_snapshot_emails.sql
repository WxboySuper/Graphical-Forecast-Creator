-- Email hashes of deleted accounts, so a retained migration snapshot is never imported again.
CREATE TABLE IF NOT EXISTS deleted_snapshot_emails (
  email_hash TEXT PRIMARY KEY,
  deleted_at TEXT NOT NULL
);
