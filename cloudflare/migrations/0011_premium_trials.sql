-- Trial records deliberately outlive account deletion. A pending reservation
-- holds both keys until Stripe confirms that Checkout expired or a trial began.
CREATE TABLE premium_trials (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL UNIQUE,
  verified_email TEXT NOT NULL UNIQUE,
  operation TEXT NOT NULL,
  started_subscription TEXT
);

-- Queue reminder intent without copying email addresses into another table.
-- A sender can look up the account's current verified address at delivery.
CREATE TABLE premium_trial_reminders (
  trial_id TEXT NOT NULL REFERENCES premium_trials(id),
  stage TEXT NOT NULL CHECK (stage IN ('seven_days', 'three_days', 'paused')),
  trial_end TEXT NOT NULL,
  message TEXT NOT NULL,
  action_url TEXT NOT NULL,
  PRIMARY KEY (trial_id, stage)
);
