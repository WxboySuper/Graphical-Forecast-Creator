CREATE TABLE IF NOT EXISTS deleted_account_billing (
  stripe_customer_id TEXT PRIMARY KEY,
  clerk_id TEXT,
  legacy_uid TEXT,
  deleted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS deleted_account_billing_clerk_idx ON deleted_account_billing(clerk_id);
CREATE INDEX IF NOT EXISTS deleted_account_billing_legacy_idx ON deleted_account_billing(legacy_uid);
