import trial from '../server/premium-trial.js';

const FROM = 'contact@gfcweather.com';
const REPLY_TO = 'contact@gfcweather.com';
const BATCH_SIZE = 50;

export async function deliverTrialReminders(db, env, { sendEmail } = {}) {
  // The Cloudflare Email Sending binding (send_email) PREMIUM_TRIAL_EMAIL is declared in the beta and
  // production Clerk+D1 Wrangler configs, but it takes effect only after a future deploy, and
  // delivery still requires the trial flag.
  const binding = env.PREMIUM_TRIAL_EMAIL;
  if (!trial.premiumTrialEnabled(env) || typeof binding?.send !== 'function') return;
  const send = sendEmail ?? ((message) => binding.send(message));

  const { results } = await db.prepare(`
    SELECT trial_id, stage FROM premium_trial_reminders
    WHERE delivery_status = 'pending' AND sent_at IS NULL
    ORDER BY trial_end, trial_id, stage LIMIT ?
  `).bind(BATCH_SIZE).all();

  let deliveryError;
  for (const { trial_id: trialId, stage } of results) {
    // Keep the claim even if the Worker stops after the email binding may have accepted the message.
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
        await send({
          from: FROM,
          to: reminder.email,
          replyTo: REPLY_TO,
          subject: stage === 'paused' ? 'Your GFC Premium trial has ended'
            : `Your GFC Premium trial ends on ${reminder.trial_end.slice(0, 10)}`,
          text: `${reminder.message}\n\nAdd a card from your account page: ${reminder.action_url}\n\nReplies go to ${REPLY_TO}.`,
        });
        status = 'sent';
      } catch (error) {
        status = 'failed';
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
