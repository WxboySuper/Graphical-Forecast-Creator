# v3 test copy: Clerk and Stripe test-mode runs

For the private `gfc-v3-test` Worker only. Scripts refuse any key that is not `pk_test_` / `sk_test_`, any other Worker name, and any URL that is not that Worker's `workers.dev` hostname.

## Inputs

| Variable | Value |
| --- | --- |
| `GFC_V3_TEST_ENV_FILE` | Path to an env file outside the repository with `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `STRIPE_SECRET_KEY` |
| `GFC_V3_TEST_URL` | The test copy's URL. Keep it out of the repository. |
| `GFC_V3_TEST_WRANGLER_CONFIG` | Path to `wrangler.v3test.jsonc` (setup only, not committed) |

## Before the first run

- The deployed test copy must be a beta build made with the same `CLERK_PUBLISHABLE_KEY` (`VITE_CLERK_PUBLISHABLE_KEY`), since the key is compiled into the app. These scripts do not build or deploy.
- Its D1 database must have the migrations in `cloudflare/migrations` applied.
- The Clerk development instance needs email + password sign-up enabled.
- In the Stripe test dashboard, save a customer portal configuration once.
- `npx wrangler@4` must be signed in to the account that owns the Worker.

## Run

```
pnpm run testmode:setup            # dry run: prints the plan, calls nothing
pnpm run testmode:setup --apply    # test prices, test webhook, Worker secrets
pnpm run test:testmode             # Playwright; skips without the variables above
```

Each `--apply` replaces the webhook endpoint for the test URL, because Stripe returns a signing secret only when an endpoint is created.

## What the specs cover

- `e2e/testmode/auth-cloud.spec.ts`: sign-up and password sign-in with `+clerk_test` addresses and a Clerk testing token; cloud save refused when free; save, load and delete when premium; load and delete after premium lapses.
- `e2e/testmode/stripe.spec.ts`: hosted Checkout with a test card, premium granted by the webhook, billing portal, immediate cancel; renewal, failed payment and cancel at period end on test clocks. Clock subscriptions are created through the API because Checkout cannot attach a customer to a clock; they carry the same `metadata.clerkId` the Worker reads.

Stripe does not promise the hosted Checkout page's selectors, so that step may need updating.

Specs delete their Clerk users, test clocks and customers. Their D1 rows stay in the test database, because no Clerk webhook is configured here.
