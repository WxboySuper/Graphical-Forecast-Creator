# v3 sign-in and account recovery

For the one-way move from Firebase sign-in to Clerk (#1913). Firebase passwords are not imported, so everyone signs in again.

## How saved data is matched

The Worker links saved data to a Clerk account by the account's **verified primary email**, on first sign-in. It does not matter whether Firebase had verified that address: the person proves they own it to Clerk.

## Draft user notice (not sent; needs the maintainer's approval)

> **GFC is moving to a new sign-in**
>
> With GFC 3.0, your old password stops working and you will need to get back into your account. Your saved cloud forecasts and settings come with you if you use **the same email address**.
>
> 1. Open GFC and choose **Sign in**.
> 2. Use the same email address as before. If you used Google, choose Google again. If you used a password, create your account with that email and set a new password.
> 3. Confirm the email Clerk sends you.
>
> Cannot get into that email address, or your forecasts are missing? Write to contact@gfcweather.com.
>
> Forecasts saved on your own device are not affected.

## Support cases

| Case | What happens | What to do |
| --- | --- | --- |
| Email was never verified in Firebase | Links normally once Clerk verifies it | Nothing extra |
| Used a different email at sign-in | A new, empty account | Ask them to sign in with the old address |
| Cannot receive at the old address | Data cannot link automatically | Handle by hand through contact@gfcweather.com. Never link on a claimed email alone; ask for proof of ownership, and escalate to the maintainer |
| "Already linked to another account" (409) | Another Clerk account holds that email or old user ID | Maintainer checks both accounts before changing anything |
| Saved data over the import limits (409) | Nothing is imported; the snapshot is kept | Maintainer imports by hand |
| Never returns | Snapshot stays stored, no account is created | Follow the retention decision in the privacy policy |
| Wants deletion | Clerk owns deletion (`user.deleted`). The Worker records the deletion so the migration snapshot is never imported again; the snapshot copy stays | If they never signed in nothing is recorded, so escalate to the maintainer. Delete the retained snapshots once the migration window closes. Requests by email follow the privacy policy's contact path |

## Check before sending

- Walk steps 1 to 3 with a test account on the production target, for both Google and password sign-in.
- Confirm a premium test account keeps premium after linking.
- The import reports profiles without an email and duplicate emails as failures. Resolve them before cutover.
