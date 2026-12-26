import trial from '../server/premium-trial.js';
import { sendTrialEmail } from './premium-trial-smtp.mjs';

const REPLY_TO = 'contact@gfcweather.com';
const BATCH_SIZE = 50;

export async function deliverTrialReminders(db, env, { sendEmail = sendTrialEmail } = {}) {
  const username = env.PREMIUM_TRIAL_SMTP_USER;
  const password = env.PREMIUM_TRIAL_SMTP_PASSWORD;
  if (!trial.premiumTrialEnabled(env) || !username?.trim() || !password) return;

  const { results } = await db.prepare(`
    SELECT trial_id, stage FROM premium_trial_reminders
    WHERE delivery_status = 'pending' AND sent_at IS NULL
    ORDER BY trial_end, trial_id, stage LIMIT ?
  `).bind(BATCH_SIZE).all();

  let deliveryError;
  for (const { trial_id: trialId, stage } of results) {
    // Keep the claim even if the Worker stops after SMTP may have accepted the message.
    const reminder = await db.prepare(`
      UPDATE premium_trial_reminders SET delivery_status = 'sending'
      WHERE trial_id = ? AND stage = ? AND delivery_status = 'pending' AND sent_at IS NULL
      RETURNING trial_end, message, action_url, (
        SELECT u.email FROM premium_trials t JOIN users u
          ON (u.clerk_id = t.account_id OR 'firebase:' || u.legacy_uid = t.account_id)
        WHERE t.id = premium_trial_reminders.trial_id AND u.email_verified = 1
      ) AS email
    `).bind(trialId, stage).first();
    if (!reminder) continue;

    let status = 'skipped';
    if (reminder.email) {
      try {
        await sendEmail({
          username,
          password,
          from: env.PREMIUM_TRIAL_SMTP_FROM || username,
          to: reminder.email,
          replyTo: REPLY_TO,
          subject: stage === 'paused' ? 'Your GFC Premium trial has ended'
            : `Your GFC Premium trial ends on ${reminder.trial_end.slice(0, 10)}`,
          body: `${reminder.message}\n\nAdd a card from your account page: ${reminder.action_url}\n\nReplies go to ${REPLY_TO}.`,
        });
        status = 'sent';
      } catch (error) {
        status = error?.accepted ? 'sent' : 'failed';
        deliveryError ??= error;
      }
    }

    await db.prepare(`
      UPDATE premium_trial_reminders SET delivery_status = ?, sent_at = ?
      WHERE trial_id = ? AND stage = ? AND delivery_status = 'sending'
    `).bind(status, status === 'sent' ? new Date().toISOString() : null, trialId, stage).run();
  }
  if (deliveryError) throw deliveryError;
}
