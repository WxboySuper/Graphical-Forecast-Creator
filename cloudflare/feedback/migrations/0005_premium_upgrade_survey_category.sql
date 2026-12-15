-- Allow the dedicated Premium upgrade survey feedback category.
CREATE TABLE feedback_next (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  uid_hash TEXT NOT NULL,
  email TEXT,
  category TEXT NOT NULL CHECK (category IN ('bug', 'idea', 'praise', 'question', 'other', 'premium-upgrade-survey')),
  message TEXT NOT NULL,
  page TEXT NOT NULL,
  app_version TEXT NOT NULL,
  build_target TEXT NOT NULL CHECK (build_target IN ('beta', 'production')),
  plan TEXT CHECK (plan IS NULL OR plan IN ('free', 'premium')),
  viewport TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'handled')),
  handled_at INTEGER,
  discord_status TEXT NOT NULL DEFAULT 'disabled' CHECK (discord_status IN ('pending', 'sent', 'failed', 'disabled')),
  user_agent TEXT NOT NULL DEFAULT '',
  discord_thread_id TEXT
);

INSERT INTO feedback_next (
  id, created_at, uid_hash, email, category, message, page, app_version, build_target, plan, viewport,
  status, handled_at, discord_status, user_agent, discord_thread_id
)
SELECT
  id, created_at, uid_hash, email, category, message, page, app_version, build_target, plan, viewport,
  status, handled_at, discord_status, user_agent, discord_thread_id
FROM feedback;

DROP TABLE feedback;
ALTER TABLE feedback_next RENAME TO feedback;

CREATE INDEX feedback_created_id_idx ON feedback(created_at DESC, id DESC);
CREATE INDEX feedback_uid_created_idx ON feedback(uid_hash, created_at DESC);
CREATE INDEX feedback_status_created_id_idx ON feedback(status, created_at DESC, id DESC);
CREATE INDEX feedback_target_created_id_idx ON feedback(build_target, created_at DESC, id DESC);
CREATE INDEX feedback_category_created_id_idx ON feedback(category, created_at DESC, id DESC);