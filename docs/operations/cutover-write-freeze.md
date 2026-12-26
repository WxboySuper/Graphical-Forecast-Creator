# Cutover write freeze runbook

This runbook covers the freeze window of the one-way cutover from Firebase + the VPS (`server/`) to Cloudflare Clerk + D1. There is no return to Firebase. The freeze exists so that the final Firestore snapshot is consistent, and the **abort path is only valid before D1 takes real writes**.

Nothing in this runbook deploys on its own. Each step is manual and needs the release owner's go-ahead.

> **Dec 25: the cutover is a full scheduled outage.** The old APIs are stopped, not only frozen, so follow [Scheduled outage](cutover-runbook.md#scheduled-outage). The Firestore freeze rules and the export below still apply. The `GFC_WRITE_FREEZE` steps and their `503` checks are not used in that plan.

## 🧊 What is frozen

| Layer | Switch | Writes | Reads |
|-------|--------|--------|-------|
| VPS API (`server/`) | `GFC_WRITE_FREEZE=true` | `POST`, `PUT`, `PATCH`, `DELETE` get `503` with `code: "write_freeze"` and `Retry-After: 300`. Stripe webhook gets `503`, so Stripe keeps and retries the event. | `GET`/`HEAD` keep working. `/api/sentry-tunnel` stays open (telemetry only). The boot-time capability write is skipped too, so a restart during the window writes nothing. |
| Firestore (client writes go direct) | `server/cutover/firestore.freeze.rules`, deployed by hand | Client writes are denied by rules. | Reads allowed for the same paths as `firestore.rules`. |

The VPS uses the Admin SDK, which bypasses Firestore rules. The VPS switch is what stops server-side writes. The rules file is what stops the web client.

## ✅ Before the window

1. The release owner picks the window and approves it.
2. **No deploy during the freeze.** The production deploy (`deploy-main-to-vps.yml`) rewrites `/opt/gfc-analytics/config/.env` from generated values. Any deploy during the freeze drops `GFC_WRITE_FREEZE` and silently unfreezes the API. See [known gaps](#known-gaps).
3. Run the checks on the release commit:

   ```bash
   pnpm run test:firestore-freeze
   npm test --prefix server
   ```

4. In the Stripe dashboard, confirm there are no webhook events already failing or retrying.
5. **List every API on the production Firebase project.** `gfc-staging-analytics` runs on the same host and uses the same Firebase credentials as production. Its public `/api/cloud-cycles` route accepts saves from signed-in premium users through the Admin SDK, which bypasses the frozen rules. Any API left writable can save forecasts during or after the export, and those saves would be missing from D1. Freeze or stop staging with the same steps as production, and treat it as a writer in every check below.

## 🪜 Order of freeze

Freeze the APIs first, then the client rules, then export. The export runs last so the snapshot is taken after every writer stops.

1. **Freeze the VPS APIs.** Do this for both `gfc-analytics` (production) and `gfc-staging-analytics`. Staging can be stopped instead (`pm2 stop gfc-staging-analytics`) if it is not needed during the window, but stopped is not the same as frozen: confirm it is down with `pm2 status` before continuing.
   - On the production host, set `GFC_WRITE_FREEZE=true` in the `.env` that the process reads (`/opt/gfc-analytics/current/.env`, copied from `config/.env` at deploy). Set it in both files so a restart keeps it. Do the same for the staging process's env file.
   - Restart each process with pm2 (`pm2 restart gfc-analytics`, `pm2 restart gfc-staging-analytics`), then check the startup log for `[analytics] GFC_WRITE_FREEZE is on`.
   - Run the [API checks](#api-checks) below against the production host and the staging host.

2. **Deploy the freeze Firestore rules by hand.** The Firebase CLI reads `firestore.rules` from `firebase.json`. Do this in a **throwaway checkout**, never in the working tree you commit from:

   ```bash
   # In a throwaway clone of the release commit:
   cp server/cutover/firestore.freeze.rules firestore.rules
   firebase deploy --only firestore:rules --project <firebase-project-id>
   ```

   Never commit the copied `firestore.rules`. Confirm the project ID with the release owner first ([firestore-rules-deployment.md](firestore-rules-deployment.md)).

3. **Wait for in-flight work.** Give running requests a minute to finish. Requests that started before the freeze may still write.

4. **Run the final export** ([below](#final-export)).

5. **Run the verification checklist** ([below](#verification)).

Only after step 5 passes does the cutover itself start. That work is outside this runbook.

### ⚠️ Stripe events during the window

Events sent during the freeze are refused, so Stripe keeps them and retries for up to three days. They are not in the final snapshot, and the VPS does not process them while frozen. **Decided by the owner (Dec 25):** after D1 is live, let Stripe retry, then resend the events that are still failed from the Stripe dashboard. Do not resend before D1 is ready. Keep the window well inside Stripe's retry period.

## Final export

Run the export script against the Firestore project, with the admin credentials loaded from the private env file (never from the repo):

```bash
node server/export-firestore-beta-snapshot.mjs --output <private-directory-outside-repo> [--include-emails <file>]
```

- Required env vars: `FIREBASE_ADMIN_PROJECT_ID`, `BETA_FIREBASE_PROJECT_ID` (both must be the same project), `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`.
- The `--output` directory must not exist yet. The script creates it with owner-only permissions.
- The output contains personal data. Keep it outside the repo, restrict access, and never commit it.
- Record the export's `full-snapshot.jsonl` line count and SHA-256 in the private release log.
- Upload and verify it with [production-snapshot-upload.md](production-snapshot-upload.md).

## Verification

### API checks

Replace `<api-host>` with the production API host, then repeat every check with the staging API host. Every API on the Firebase project must refuse writes before the export starts. The freeze check runs before auth, so these work without credentials.

```bash
# Writes are refused with a clear 503 and a retry hint
curl -i -X POST https://<api-host>/api/cloud-cycles
# Expect: HTTP/2 503, Retry-After: 300, body contains "code":"write_freeze"

# Stripe webhook is refused, not processed
curl -i -X POST https://<api-host>/api/billing/webhook
# Expect: HTTP/2 503, Retry-After: 300

# Reads keep working
curl -i https://<api-host>/api/billing/config
curl -i https://<api-host>/api/health
# Expect: HTTP/2 200 for both
```

- The unsigned curl above is not a Stripe event, so it does not appear in the Stripe dashboard. The real check is that a real held event shows as failed and queued for retry in Stripe, not delivered.

### Firestore checks

- In the Firebase console, confirm the deployed rules match `server/cutover/firestore.freeze.rules`.
- Using the hostile-client matrix in [firestore-rules-deployment.md](firestore-rules-deployment.md) with dedicated test accounts: signed-out and owner writes are denied, and owner reads still succeed.

### Snapshot checks

- The export finished without errors, and the line count and hash are recorded.

## ↩️ Abort (before D1 takes real writes)

Only use this path before D1 accepts real writes. After that, the cutover cannot be reversed by this runbook.

1. **Restore the live Firestore rules.** From a clean checkout of `main`, deploy the real `firestore.rules`:

   ```bash
   firebase deploy --only firestore:rules --project <firebase-project-id>
   ```

2. **Unfreeze the APIs.** Set `GFC_WRITE_FREEZE=false` (or remove it) in both env files for production and staging, restart `gfc-analytics` and `gfc-staging-analytics` with pm2 (or start staging again if it was stopped), and confirm the freeze log line is gone. Then `POST /api/cloud-cycles` no longer returns `503` for the freeze on either host.
3. **Stripe.** Confirm the held events deliver. Resend any that Stripe marks as failed from the dashboard's event list.
4. **Check the app.** Sign in, save a forecast, and confirm the write succeeds.
5. **Record the abort** and the reason in the private release log. Keep the export for reference.

## Known gaps

- **Deploys drop the switch.** The production deploy writes `config/.env` from generated values and does not preserve `GFC_WRITE_FREEZE`. Until the workflow preserves it, do not deploy during a freeze, and check the switch after any deploy.
- **The Cloudflare Worker has its own switch.** `server/` and the Worker are frozen separately. Set the Worker's with `wrangler secret put GFC_WRITE_FREEZE --config <worker config>` (value `true`) so a deploy does not drop it, and lift it with `wrangler secret delete GFC_WRITE_FREEZE`. While on, the Worker refuses every API request except public reads (account reads can create rows), returns `503` to webhooks so they are retried, and skips scheduled jobs.
- **Stripe retry period.** Stripe stops retrying after about three days. A freeze that runs longer risks losing events.
