# Testing and code-documentation rules

## Where tests live

| Kind | Location | Runner |
|------|----------|--------|
| Unit/component | beside the module under `src/` | Jest + Testing Library |
| Server | beside the route/service under `server/` | `npm test --prefix server` (finds nested suites) |
| Scripts | beside script in `scripts/`, `scripts/lib/` | `pnpm run test:scripts` |
| Browser workflows | `e2e/*.spec.ts` | Playwright (`pnpm run test:e2e`) |
| Firestore rules | `tests/firestore.rules.test.mjs` | `pnpm run test:firestore-rules` (emulator) |
| Feature flags | `src/config/flags.baseline.test.tsx`, `server/lib/flags.test.js`, `scripts/flags.test.mjs` | `pnpm flags check` plus the suites above |

## Rules

- Test user-visible behaviour and security boundaries, not implementation shape.
- Keep behaviour groups together; split a file when unrelated concerns make failures hard to locate.
- Remove a test only with evidence its behaviour is covered elsewhere. Never swap workflow coverage for implementation-shaped assertions.
- Focused run first: `pnpm test --runInBand <path>`. Use the full CI matrix before calling a cross-cutting change done.
- Timezone-sensitive toolbar test: `pnpm run test:toolbar:timezone`.
- Coverage exclusions in `jest.config.js` need an owner and justification in [`coverage-exclusions.md`](../coverage-exclusions.md); update both together.
- CI progress: the Jest (`scripts/lib/jest-progress-reporter.cjs`, only when `CI` is set) and Playwright (`e2e/progressReporter.ts`) reporters print `[ n/total  pct%] RUN|PASS|FAIL|DONE` lines counting completed tests. Keep the two formats aligned.
- Type-checks for tests: `pnpm run typecheck:test`; e2e: `typecheck:e2e`.

## Feature flag tests

Per-target baseline checks are derived from `server/flags.json`, so a new flag is covered automatically. Write a test only for the feature's own behavior, using `withFlag` from `src/testing/flags.ts`. See [feature-exposure.md](feature-exposure.md).

## When to write code comments

Comment only when a reader cannot infer the contract from names and types. Do not add symbol-name comments to satisfy a linter or audit.

Worth documenting:

- **Persistence helpers**: the fallback applied to malformed stored data (nothing malformed may reach Redux).
- **Monitor adapters**: the source format and normalisation boundary (timestamps, alert payloads, map metadata).
- **Geometry/verification utils**: pure; no input mutation, deterministic ordering, explicit handling of empty/invalid geometry.
- **Hooks**: what is started, what is cleaned up (timers, subscriptions, in-flight requests), which state transition is coordinated.
- **Selectors**: fallback when a day is absent; whether they return active day, requested day, or whole forecast.
- **Custom-layer utils**: preserve ordering, normalise persisted values, immutable reducer updates.
- **Test harness helpers**: the observable condition they establish.

Test fixtures are not held to doc-comment rules; comment only a non-obvious setup invariant.

## Firestore to D1 migration rehearsal

`cloudflare/migration-rehearsal/` is a local rehearsal of the beta Clerk+D1 first-login migration and Stripe billing webhook paths. It uses only generated synthetic accounts. Clerk and Stripe calls are stubbed in process, the stub throws on any unexpected outbound fetch, and it needs no credentials or network.

- Focused regression tests (local Miniflare D1, under a minute): `pnpm run test:migration-rehearsal`.
- Full synthetic run: `pnpm run rehearse:migration -- --seed 20261214 --out .\migration-rehearsal-report.json`. The full 500-account run takes 10 to 20 minutes; `--limit N` runs a smaller sign-in sample and skips the webhook and quota phases.

The full run applies the real `cloudflare/migrations` files to a local Miniflare D1 database, signs synthetic users in through the real Worker handler, verifies counts and sha256 checksums per user, and replays signed Stripe webhook scenarios. It is not part of CI. See `cloudflare/migration-rehearsal/README.md` for what it covers, fixed-bug regressions, and production gaps.

## Combined local test command

`pnpm test` runs Jest only, so `pnpm test --runInBand <path>` stays a focused run. `pnpm run test:all` runs every unit suite CI runs plus the migration rehearsal: Jest, the Cloudflare Worker tests, the migration rehearsal, the repository script tests and the analytics server tests. Install the server package first with `npm ci --prefix server` (it has its own `package-lock.json`). Run `pnpm run test:all` before opening a PR that touches `scripts/`, `server/` or `cloudflare/`.
