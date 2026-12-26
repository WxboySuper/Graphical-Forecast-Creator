# v3 sign-in and account recovery

For the one-way move from Firebase sign-in to Clerk (#1913). Firebase passwords are not imported, so everyone signs in again.

## How saved data is matched

The Worker links saved data to a Clerk account by the account's **verified primary email**, on first sign-in. It does not matter whether Firebase had verified that address: the person proves they own it to Clerk.

## User notice (wording approved 2026-12-23, not sent; sending needs the maintainer's approval)

Channels (maintainer's decision, 2026-12-24): the maintainer posts a Discord notice, and the app shows a banner. Email is undecided: do not send any.

> **Sign in again for GFC 3.0**
>
> GFC has a new account system. **Your account data is safe**, including your saved cloud forecasts and settings. You just need to sign in once more, using **the same email as before**.
>
> - **Used Google?** Choose **Continue with Google** and pick the same Google account.
> - **Used email and password?** Create your account with the same email and choose a password. Then confirm the email we send you.
>
> Can't get into your old email, or something's missing? Contact contact@gfcweather.com and we'll help.

### In-app banner (short form wording not yet explicitly approved)

`Sign in again for GFC 3.0: use the same email as before. Your account data is safe.`

The banner is ready in `deploy/signin-notice-banner.json` and is off. When the maintainer approves showing it (cutover):

1. Set the GitHub repository variable `PRODUCTION_SIGNIN_BANNER` to `true` before the `clerk-d1` stable release deploys.
2. To take it down, delete the variable and redeploy.

Leave `public/alert-banner.json` disabled. This switch covers only the `clerk-d1` production deploy.

### Email to all account holders

Checked 2026-12-24: the repository and its GitHub secrets have no email sending service, mailing list or bulk send script. Sign-in and payment emails from Clerk or Stripe are automatic and are not a way to send this notice. Emailing everyone would need a new sending service (with sender setup on gfcweather.com) and the account address list, which stays outside the repository.

## Support cases

| Case | What happens | What to do |
| --- | --- | --- |
| Email was never verified in Firebase | Links normally once Clerk verifies it | Nothing extra |
| Used a different email at sign-in | A new, empty account | Ask them to sign in with the old address |
| Cannot receive at the old address | Data cannot link automatically | Handle by hand through contact@gfcweather.com. Never link on a claimed email alone; ask for proof of ownership, and escalate to the maintainer |
| "Already linked to another account" (409) | Another Clerk account holds that email or old user ID | Maintainer checks both accounts before changing anything |
| Saved data over the import limits (409) | Nothing is imported; the snapshot is kept | Maintainer imports by hand |
| Never returns | Snapshot stays stored, no account is created | Follow the retention decision in the privacy policy |
| Wants deletion | Clerk owns deletion (`user.deleted`). The Worker records the deletion so the migration snapshot is never imported again; the snapshot copy stays until deleted | If they never signed in nothing is recorded, so escalate to the maintainer. Snapshots are kept 12 months, or deleted sooner if the user asks (see the cutover runbook): when they ask, the maintainer deletes their snapshot copy. Requests by email follow the privacy policy's contact path |

## Check before sending

- Walk both sign-in paths in the notice with a test account on the production target, for both Google and password sign-in.
- Confirm a premium test account keeps premium after linking.
- The import reports profiles without an email and duplicate emails as failures. Resolve them before cutover.
