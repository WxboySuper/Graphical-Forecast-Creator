ALTER TABLE premium_trial_reminders ADD COLUMN sent_at TEXT;
ALTER TABLE premium_trial_reminders ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (delivery_status IN ('pending', 'sending', 'sent', 'skipped', 'failed'));
