# CI and gotchas

## CI jobs (`.github/workflows/ci.yml`, "Checks | CI")

| Job | Runs | Reproduce locally |
|-----|------|-------------------|
| `pr-governance` | branch policy, changelog policy, stable release-line and hotfix policy | `node scripts/check-changelog-pr.mjs` (needs PR env), `validate-branch-policy.mjs` |
| `package-version-policy` | script tests; package version valid for target branch | `pnpm run test:scripts` |
| `typecheck` | app, tooling, test-type regression baseline, e2e | `pnpm run typecheck`, `typecheck:tooling`, `typecheck:test`, `typecheck:e2e` |
| `lint` | ESLint | `pnpm run lint` |
| `feature-exposure-policy` | flag registry validation, dev flags past `removeBy` | `pnpm flags check` |
| `firestore-rules` | hostile-client rules tests (needs Java 25+ for the Firebase emulator) | `pnpm run test:firestore-rules` |
| `license-policy` | third-party license check | `node scripts/check-third-party-licenses.mjs` |
| `dependency-maintenance` | `pnpm audit` root + server | `pnpm audit` |
| `build-and-test` | geo asset integrity, Tailwind snapshot freshness, build, bundle budget, Jest coverage, US-timezone toolbar test, server tests | see below |
| weather tests | Python unittest for Auto-TSTM | `python -m unittest discover -s server/weather -p 'test_*.py'` |
| e2e | Playwright | `pnpm run test:e2e` |

Other automation (OpenCode, Todoist, release): [release-ops](release-ops.md), [opencode-maintenance](../operations/opencode-maintenance.md).

## Gotchas

- **pnpm version**: `package.json` pins `pnpm@10.30.3` (`packageManager`). Older text saying pnpm 9 is wrong. The `server/` package is separate and uses npm (`server/package-lock.json`).
- **Generated Tailwind CSS is committed**: `src/tailwind.generated.css` comes from `pnpm run css:build` (runs as `prebuild`). CI fails if it is stale. After adding utility classes, run `pnpm run css:build` and commit the result.
- **TypeScript**: `typescript` is the TS6 compatibility package for `typescript-eslint`; `@typescript/native` (TS 7) provides the fast `tsc`. Use the pnpm scripts, not a global `tsc`.
- **Test type-check baseline**: `scripts/test-type-errors-baseline.json` records tolerated test type errors; do not add new ones, and lower the baseline when you fix some.
- **Geo assets**: vendored boundary datasets are integrity-checked (`scripts/validate-geo-assets.mjs`); see [geo-boundary-datasets](../geo-boundary-datasets.md).
- **Mesoscale ingest**: Python dependencies are pinned in `scripts/mesoscale/requirements.txt`; install them before running `python -m unittest discover -s scripts/mesoscale -p 'test_*.py'`. GitHub Actions uses Ubuntu system ecCodes with JPEG support for RAP GRIB decoding; a local ecCodes wheel may lack JPEG. The scheduled workflow stays disabled until `MESOSCALE_INGEST_ENABLED=true` is set as a repository variable and the documented R2 secrets exist. See [catalog contract](../architecture/mesoscale-catalog-contract.md) and [ingest operations](../architecture/mesoscale-ingest-operations.md).
- **Timezones**: discussion/toolbar dates are wall-clock sensitive; run `pnpm run test:toolbar:timezone` when touching them ([discussion times](../architecture/discussion-wall-clock-times.md)).
- **OCR merge gate (`ocr-review`)**: `.github/workflows/ocr-review.yml` runs on every PR head and fails the required check when:
  - the review did not complete, or a finding was reported but could not be posted as an inline thread (nothing would block it);
  - this run reports a high or critical finding;
  - an open high or critical bot thread from an earlier run has no later commit that changed its flagged file. Resolution state is not read, so a resolved thread, a same-head rerun, or a trivial follow-up commit does not clear it. If the finding's commit is gone (force-push, 404), the review comment's diff hunk stands in: the thread stays blocking while every flagged line is still in the head file, and clears once a flagged line changed or the file is gone at head. A thread with no usable hunk falls back to the blob comparison.

  Medium and lower findings pass this check. Their open threads block through the branch ruleset (`required_review_thread_resolution`). The pinned action's `incremental` mode only skips re-posting overlapping comments. It never clears or resolves a thread. The gate script is covered by `scripts/lib/ocr-review-workflow.test.mjs`, which runs it against a fake GitHub client.
- **No branch protection** on `main` (see [reference](reference.md#github)). Check CI yourself before declaring done.
- **Bot commits**: changelog drafter and Dependabot automation push to PR branches. `git pull --rebase` before pushing again.
- **Dependabot entries** in `CHANGELOG.md` sit under a `<!-- dependabot-automation -->` marker; do not hand-edit inside it.
- **Hostnames**: beta is `beta.gfcweather.com`; some old comments say `beta-gfc.weatherboysuper.com`.
- **Release and deploy workflows** act on real infrastructure. Beta releases and deploys may be started without asking; ask before a production one (see [release operations](release-ops.md)). Never run secret-touching workflows unless asked.
- **Unused/odd labels and the Leaflet wording** in GitHub label descriptions are stale; the map is OpenLayers (`ol`).
- Local docs checks: `node --test scripts/build-local-docs.test.mjs` verifies every markdown link/anchor in the corpus. Run it after editing docs.

## JavaScript bundle budgets

CI runs `node scripts/check-bundle-budget.mjs` after `pnpm run build`.

The checker follows each built chunk's static imports. It measures the entry's eager closure for `/`, then adds each direct lazy page's static closure to that same baseline. The background categorical worker is included in first-load totals because `App` starts it after the initial agreements. The Turf fallback is measured as its own lazy load. Dynamic imports inside a workspace, such as discussion and export tools, stay out until that user opens them.

Transfer budgets use Brotli quality 11 per JS file. The total ceiling uses raw bytes and includes every chunk, even workers and nested lazy routes. The entry also keeps a raw per-file cap. The current local build measured on `c68b16c` produced these first-load sizes:

| Path or chunk | Current | Limit | Headroom |
|---|---:|---:|---:|
| Entry chunk, raw | 364.2 KiB | 400 KiB | 9.8% |
| `/`, including the background worker | 489.9 KiB Brotli | 540 KiB | 10.2% |
| `/forecast/severe` and `/forecast/custom` | 785.2 KiB Brotli | 870 KiB | 10.8% |
| `/forecast/mesoscale` | 666.5 KiB Brotli | 740 KiB | 11.0% |
| `/forecast/winter` | 492.3 KiB Brotli | 545 KiB | 10.7% |
| `/verification` | 728.1 KiB Brotli | 805 KiB | 10.6% |
| `/monitor` | 669.4 KiB Brotli | 740 KiB | 10.5% |
| `/cloud` | 501.6 KiB Brotli | 555 KiB | 10.6% |
| `/custom-products` | 498.0 KiB Brotli | 550 KiB | 10.4% |
| `/admin` | 492.5 KiB Brotli | 545 KiB | 10.7% |
| `/year-in-forecasting` | 523.9 KiB Brotli | 575 KiB | 9.8% |
| `/tropical` and `/collaborate` | 490.1 KiB Brotli | 540 KiB | 10.2% |
| Auto-categorical fallback, incremental | 75.7 KiB Brotli | 84 KiB | 11.0% |
| Auto-categorical worker, background | 19.4 KiB Brotli | 21.5 KiB | 10.7% |
| All emitted JS, raw | 3,805.0 KiB | 4,000 KiB | 4.9% |

Assume slow 4G at 1.6 Mbps. The 870 KiB forecast-workspace limit takes about 4.45 seconds to transfer (`870 * 1,024 * 8 / 1,600,000`). That is the JS transfer budget only. It leaves out connection setup, HTML, CSS, and JavaScript parsing. A bare `/` at its 540 KiB limit takes about 2.76 seconds on the same link.

Firebase is still in the eager closure. Its dedicated chunk is 584,632 raw bytes, 173,390 gzip bytes, and 147,939 Brotli bytes. If #2035 removes the Firebase client and its exclusive dependencies, expect the total to fall by roughly 571 KiB raw and 145 KiB Brotli. Measure again after that change and lower the affected limits to 8-12% above the new sizes. Never raise a limit without a written reason in the PR and an updated transfer-time calculation.

When a budget fails, the checker reports the overage and the largest contributing chunks. A new direct lazy import needs a named route budget in `scripts/check-bundle-budget.mjs`; if its chunk name does not match a configured route, CI fails with the missing mapping.
