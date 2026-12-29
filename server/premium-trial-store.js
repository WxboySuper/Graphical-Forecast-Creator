'use strict';

const trial = require('./premium-trial');

function reserveTrial(db, { id, accountId, email, operation }) {
  return db.prepare(`INSERT INTO premium_trials (id, account_id, verified_email, operation)
    VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`)
    .bind(id, accountId, email, JSON.stringify(operation)).run();
}

async function findTrial(db, accountId, email) {
  const rows = await db.prepare(`SELECT * FROM premium_trials
    WHERE account_id = ? OR verified_email = ? ORDER BY started_subscription IS NULL`)
    .bind(accountId, email).all();
  return rows.results[0];
}

function startTrialRecord(db, subscription) {
  if (!trial.trialEndUnix(subscription)) return;
  return db.prepare(`UPDATE premium_trials SET started_subscription = ?, operation = '{}'
    WHERE id = ? AND started_subscription IS NULL`).bind(subscription.id, subscription.metadata.gfcTrial).run();
}

function releaseTrialCheckout(db, session) {
  if (!session.metadata?.gfcTrial) return;
  return db.prepare('DELETE FROM premium_trials WHERE id = ? AND started_subscription IS NULL')
    .bind(session.metadata.gfcTrial).run();
}


function queuePausedTrialReminder(db, subscription, accountUrl) {
  const end = new Date(subscription.trial_end * 1000).toISOString();
  const message = `Premium paused after your trial ended on ${end.slice(0, 10)} UTC. `
    + 'Adding a card resumes paid Premium. Your saved products are available to view.';
  return db.prepare(`INSERT INTO premium_trial_reminders (trial_id, stage, trial_end, message, action_url)
    SELECT id, 'paused', ?, ?, ? FROM premium_trials WHERE id = ? AND started_subscription = ?
    ON CONFLICT DO NOTHING`)
    .bind(end, message, accountUrl, subscription.metadata.gfcTrial, subscription.id).run();
}

function getLegacyTrialDatabase(env = process.env) {
  const { PREMIUM_TRIAL_D1_ACCOUNT_ID: accountId, PREMIUM_TRIAL_D1_DATABASE_ID: databaseId, PREMIUM_TRIAL_D1_TOKEN: token } = env;
  if (!accountId || !databaseId || !token) throw new Error('Shared Premium trial ledger is not configured.');
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/query`;
  const query = async (sql, params) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql, params }),
      signal: AbortSignal.timeout(8000),
    });
    const body = await response.json();
    if (!response.ok || !body.success || !body.result?.[0]?.success) {
      throw new Error('Shared Premium trial ledger query failed.');
    }
    return body.result[0];
  };
  return {
    prepare: (sql) => ({
      bind: (...params) => ({ all: () => query(sql, params), run: () => query(sql, params) }),
    }),
  };
}

module.exports = { reserveTrial, findTrial, startTrialRecord, releaseTrialCheckout, queuePausedTrialReminder, getLegacyTrialDatabase };
