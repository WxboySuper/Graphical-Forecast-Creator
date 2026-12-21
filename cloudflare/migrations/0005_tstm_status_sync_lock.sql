CREATE TABLE IF NOT EXISTS tstm_status_sync_locks (
  lock_name TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
