import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import trial from '../server/premium-trial.js';
import { queueTrialReminders } from './premium-trial.mjs';
import { deliverTrialReminders } from './premium-trial-delivery.mjs';
import store from '../server/premium-trial-store.js';
const { findTrial, releaseTrialCheckout, reserveTrial, startTrialRecord } = store;

function trialDatabase(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(new URL('./migrations/0011_premium_trials.sql', import.meta.url), 'utf8'));
  sqlite.exec(`
    CREATE TABLE user_entitlements (user_id TEXT, data_json TEXT);
    CREATE TABLE users (clerk_id TEXT, legacy_uid TEXT, email TEXT, email_verified INTEGER);
    INSERT INTO users VALUES ('user', NULL, 'current@example.com', 1);
  `);
  const db = {
    prepare(query) {
      const statement = sqlite.prepare(query.replaceAll('?1', '?').replace('?2', '?'));
      return { bind: (...args) => ({
        run: () => statement.run(...(query.includes('?1') ? [args[0], args[0], args[0], args[0], args[1]] : args)),
        all: () => ({ results: statement.all(...args) }),
        first: () => statement.get(...args),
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

const deliveryEnv = {
  PREMIUM_TRIAL_ENABLED: 'true',
  PREMIUM_TRIAL_EMAIL: { send: async () => {} },
};

function deliveryDatabase(t) {
  const { db, sqlite } = trialDatabase(t);
  sqlite.exec(readFileSync(new URL('./migrations/0012_premium_trial_reminder_delivery.sql', import.meta.url), 'utf8'));
  const queue = (id, accountId, stage = 'seven_days') => {
    sqlite.prepare('INSERT INTO premium_trials (id, account_id, verified_email, operation) VALUES (?, ?, ?, ?)')
      .run(id, accountId, `${id}@example.com`, '{}');
    sqlite.prepare('INSERT INTO premium_trial_reminders (trial_id, stage, trial_end, message, action_url) VALUES (?, ?, ?, ?, ?)')
      .run(id, stage, '2026-12-30T00:00:00Z', 'Stored reminder.', 'https://gfcweather.com/account');
  };
  return { db, sqlite, queue };
}

test('delivery does no work when the flag is off or the email binding is missing', async () => {
  const db = { prepare: () => assert.fail('Delivery queried the queue') };
  const deps = { sendEmail: () => assert.fail('Delivery sent email') };
  await deliverTrialReminders(db, { ...deliveryEnv, PREMIUM_TRIAL_ENABLED: 'false' }, deps);
  await deliverTrialReminders(db, { ...deliveryEnv, PREMIUM_TRIAL_EMAIL: undefined }, deps);
  await deliverTrialReminders(db, { ...deliveryEnv, PREMIUM_TRIAL_EMAIL: {} }, deps);
  await deliverTrialReminders(db, { ...deliveryEnv, PREMIUM_TRIAL_SMTP_USER: 'sender@example.com', PREMIUM_TRIAL_SMTP_PASSWORD: 'test-only-password', PREMIUM_TRIAL_EMAIL: undefined }, deps);
});

test('overlapping delivery runs send once to the current verified address and mark sent', async (t) => {
  const { db, sqlite, queue } = deliveryDatabase(t);
  queue('old', 'user');
  const sent = [];
  const deps = { sendEmail: async (message) => { sent.push(message); } };
  await Promise.all([
    deliverTrialReminders(db, deliveryEnv, deps),
    deliverTrialReminders(db, deliveryEnv, deps),
  ]);
  await deliverTrialReminders(db, deliveryEnv, deps);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'current@example.com');
  assert.equal(sent[0].from, 'contact@gfcweather.com');
  assert.equal(sent[0].replyTo, 'contact@gfcweather.com');
  assert.equal(sent[0].subject, 'Your GFC Premium trial ends on 2026-12-30');
  assert.match(sent[0].text, /^Stored reminder\.\n\nAdd a card from your account page: https:\/\/gfcweather\.com\/account/);
  const row = sqlite.prepare('SELECT delivery_status, sent_at FROM premium_trial_reminders').get();
  assert.equal(row.delivery_status, 'sent');
  assert.ok(Number.isFinite(Date.parse(row.sent_at)));
});

test('delivery handles linked legacy accounts and skips missing or unverified accounts', async (t) => {
  const { db, sqlite, queue } = deliveryDatabase(t);
  sqlite.exec(`
    INSERT INTO users VALUES ('linked', 'legacy', 'linked@example.com', 1);
    INSERT INTO users VALUES ('unverified', NULL, 'unverified@example.com', 0);
  `);
  queue('legacy', 'firebase:legacy', 'paused');
  queue('missing', 'deleted');
  queue('unverified', 'unverified', 'three_days');
  const sent = [];
  const env = { ...deliveryEnv };
  const deps = { sendEmail: async (message) => { sent.push(message); } };
  await deliverTrialReminders(db, env, deps);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'linked@example.com');
  assert.equal(sent[0].from, 'contact@gfcweather.com');
  assert.equal(sent[0].subject, 'Your GFC Premium trial has ended');
  const skipped = sqlite.prepare("SELECT trial_id, sent_at FROM premium_trial_reminders WHERE delivery_status = 'skipped' ORDER BY trial_id").all();
  assert.deepEqual(skipped.map(({ trial_id, sent_at }) => [trial_id, sent_at]), [['missing', null], ['unverified', null]]);
});

test('delivery skips a paused reminder when the user has resumed before the daily job runs', async (t) => {
  const { db, sqlite, queue } = deliveryDatabase(t);
  sqlite.exec(`INSERT INTO user_entitlements VALUES ('user', '{"billingStatus":"active"}')`);
  queue('resumed', 'user', 'paused');
  const sent = [];
  await deliverTrialReminders(db, deliveryEnv, { sendEmail: async (message) => { sent.push(message); } });
  assert.equal(sent.length, 0);
  const row = sqlite.prepare('SELECT delivery_status, sent_at FROM premium_trial_reminders').get();
  assert.equal(row.delivery_status, 'skipped');
  assert.equal(row.sent_at, null);
});

test('delivery reports email binding errors and never reattempts a claimed reminder', async (t) => {
  const { db, sqlite, queue } = deliveryDatabase(t);
  queue('old', 'user');
  const error = new Error('Email sending failed');
  await assert.rejects(deliverTrialReminders(db, deliveryEnv, {
    sendEmail: async () => { throw error; },
  }), error);
  const row = sqlite.prepare('SELECT delivery_status, sent_at FROM premium_trial_reminders').get();
  assert.equal(row.delivery_status, 'failed');
  assert.equal(row.sent_at, null);
  await deliverTrialReminders(db, deliveryEnv, { sendEmail: () => assert.fail('Delivery retried sending') });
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
