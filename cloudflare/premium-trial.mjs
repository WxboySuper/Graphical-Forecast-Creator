export function stripeForm(value, prefix = '') {
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    const name = prefix ? `${prefix}[${key}]` : key;
    return item && typeof item === 'object' ? Object.entries(stripeForm(item, name)) : [[name, item]];
  }));
}

/** Queues each milestone once, using the current Stripe-backed entitlement. */
export function queueTrialReminders(db, accountUrl, now = new Date()) {
  return db.prepare(`
    WITH current_trials AS (
      SELECT t.id, json_extract(e.data_json, '$.trialEnd') AS trial_end,
        json_extract(e.data_json, '$.billingStatus') AS status
      FROM premium_trials t JOIN users u ON t.account_id = CASE WHEN u.legacy_uid IS NULL THEN u.clerk_id ELSE 'firebase:' || u.legacy_uid END
      JOIN user_entitlements e ON e.user_id = u.clerk_id
      WHERE t.started_subscription = json_extract(e.data_json, '$.stripeSubscriptionId')
    ), milestones AS (
      SELECT id, trial_end, CASE
        WHEN status = 'paused' THEN 'paused'
        WHEN status = 'trialing' AND julianday(trial_end) > julianday(?1)
          AND julianday(trial_end) <= julianday(?1, '+3 days') THEN 'three_days'
        WHEN status = 'trialing' AND julianday(trial_end) > julianday(?1)
          AND julianday(trial_end) <= julianday(?1, '+7 days') THEN 'seven_days'
      END AS stage FROM current_trials WHERE trial_end IS NOT NULL
    )
    INSERT INTO premium_trial_reminders (trial_id, stage, trial_end, message, action_url)
    SELECT id, stage, trial_end,
      CASE WHEN stage = 'paused' THEN 'Premium paused after your trial ended on '
        ELSE 'Your Premium trial ends on ' END
      || strftime('%Y-%m-%d', trial_end) || ' UTC. You only pay if you add a card. '
      || CASE WHEN stage = 'paused' THEN 'Adding a card resumes paid Premium. Your saved products are available to view.'
        ELSE 'Premium pauses at the end if there is no card on file.' END,
      ?2
    FROM milestones WHERE stage IS NOT NULL
    ON CONFLICT DO NOTHING
  `).bind(now.toISOString(), accountUrl).run();
}
