import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import trial from '../server/premium-trial.js';
import { queueTrialReminders } from './premium-trial.mjs';
import store from '../server/premium-trial-store.js';
const { findTrial, releaseTrialCheckout, reserveTrial, startTrialRecord } = store;

function trialDatabase(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(new URL('./migrations/0011_premium_trials.sql', import.meta.url), 'utf8'));
  sqlite.exec("CREATE TABLE user_entitlements (user_id TEXT, data_json TEXT); CREATE TABLE users (clerk_id TEXT, legacy_uid TEXT); INSERT INTO users VALUES ('user', NULL)");
  const db = {
    prepare(query) {
      const statement = sqlite.prepare(query.replaceAll('?1', '?').replace('?2', '?'));
      return { bind: (...args) => ({
        run: () => statement.run(...(query.includes('?1') ? [args[0], args[0], args[0], args[0], args[1]] : args)),
        all: () => ({ results: statement.all(...args) }),
      }) };
    },
  };
  return { db, sqlite };
}

test('the trial ledger retains both used keys and releases an expired reservation', async (t) => {
  const { db } = trialDatabase(t);
  const email = trial.normalizeTrialEmail(' PERSON@Example.com ');
  const first = { id: 'trial_1', accountId: 'user_1', email, operation: {} };
  await reserveTrial(db, first);
  assert.equal((await findTrial(db, first.accountId, email)).started_subscription, null);
  await releaseTrialCheckout(db, { metadata: { gfcTrial: first.id } });
  assert.equal(await findTrial(db, first.accountId, email), undefined);

  await reserveTrial(db, first);
  await startTrialRecord(db, { id: 'sub_1', status: 'trialing', trial_end: 2000, metadata: { gfcTrial: first.id } });
  await releaseTrialCheckout(db, { metadata: { gfcTrial: first.id } });
  await reserveTrial(db, { ...first, id: 'trial_2', accountId: 'new_account' });
  await reserveTrial(db, { ...first, id: 'trial_3', email: 'changed@example.com' });
  assert.equal((await findTrial(db, 'new_account', email)).started_subscription, 'sub_1');
  assert.equal((await findTrial(db, first.accountId, 'changed@example.com')).id, 'trial_1');
});

test('the reminder queue records each due milestone once', async (t) => {
  const { db, sqlite } = trialDatabase(t);
  await reserveTrial(db, { id: 'trial', accountId: 'user', email: 'test@example.com', operation: {} });
  const end = new Date('2026-12-30T00:00:00Z');
  await startTrialRecord(db, { id: 'sub', trial_end: end.getTime() / 1000, metadata: { gfcTrial: 'trial' } });
  const setStatus = (billingStatus) => {
    sqlite.exec('DELETE FROM user_entitlements');
    sqlite.prepare('INSERT INTO user_entitlements VALUES (?, ?)').run('user', JSON.stringify({
      stripeSubscriptionId: 'sub', trialEnd: end.toISOString(), billingStatus,
    }));
  };
  setStatus('trialing');
  for (const date of ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-27']) {
    await queueTrialReminders(db, 'https://gfcweather.com/account', new Date(date));
  }
  setStatus('paused');
  await queueTrialReminders(db, 'https://gfcweather.com/account', end);
  assert.deepEqual(sqlite.prepare('SELECT stage FROM premium_trial_reminders ORDER BY rowid').all().map((row) => row.stage),
    ['seven_days', 'three_days', 'paused']);
});
