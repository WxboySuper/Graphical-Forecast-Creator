-- Free read-only share links (#2038). A row is a frozen copy of the days its owner chose.
-- Revoking deletes the row. The Worker deletes the owner's rows on account deletion.
CREATE TABLE IF NOT EXISTS share_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(clerk_id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  cycle_date TEXT NOT NULL,
  days_json TEXT NOT NULL CHECK (json_valid(days_json)),
  -- Keep the 750000-byte ceiling synchronized with MAX_SHARE_SNAPSHOT_BYTES in share-links.mjs.
  snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json) AND length(CAST(snapshot_json AS BLOB)) <= 750000),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS share_links_user_expires_idx ON share_links(user_id, expires_at);
-- Keep this quota synchronized with MAX_ACTIVE_SHARE_LINKS in share-links.mjs.
CREATE TRIGGER IF NOT EXISTS enforce_share_link_active_limit
BEFORE INSERT ON share_links
WHEN (SELECT COUNT(*) FROM share_links WHERE user_id = NEW.user_id AND expires_at > NEW.created_at) >= 3
BEGIN
  SELECT RAISE(ABORT, 'share_link_quota_reached');
END;
