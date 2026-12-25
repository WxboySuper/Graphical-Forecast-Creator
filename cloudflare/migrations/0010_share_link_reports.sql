-- Reports are retained only while their share link exists. Account deletion removes reporter rows.
ALTER TABLE share_links ADD COLUMN disabled_at TEXT;
CREATE TABLE IF NOT EXISTS share_link_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  share_link_id TEXT NOT NULL REFERENCES share_links(id) ON DELETE CASCADE,
  reporter_user_id TEXT REFERENCES users(clerk_id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (length(reason) <= 1000),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS share_link_reports_created_idx ON share_link_reports(created_at);
CREATE INDEX IF NOT EXISTS share_link_reports_link_idx ON share_link_reports(share_link_id);
