# AGENTS.md

## Term Definitions

- **GFC**: Shorthand for Graphical Forecast Creator
- **me**: The one speaking to you
- **you**: The agent reading this.
- **user**: The person using GFC, could be a meteorologist, student, or weather enthusiest
- **forecast**: What the user is creating in GFC
- **owner/ core maintainer/ creator**: Wxboysuper/Weatherboysuper, the one writing this document and the core maintainer of the project

# GFC - Graphical Forecast Creator

Graphical Forecast Creator is a application built to give weather enthsiests alike the tools to build forecasts, monitor their forecasts, and reflect on their forecasts.

## Why is GFC so important?

GFC was created to give users an easy way to create forecasts and reflect and learn about different weather events in a hands on format where they are in the drivers seat of the type of forecasts they see almost every day.

Before GFC users would have to create janky or sometimes unstable solutions to do this task. Like manually drawing in mspaint, or photoshop or using the public version of AWIPS which isn't modern at all for the average consumer. GFC set out to find a modern solution for users.

To some this is a critical learning ground in their knowledge of the atmosphere and how to predict it. That's why having GFC and it's core features always and freely available is critical and that should always be maintained.

## Where is GFC Available?

Right now GFC is available on the web at gfcweather.com and is accessible on any platform with a web browser, though it's primarily built for desktop/large screen users, it has some mobile components.

## What can be done in GFC?

Currently there are 4 modes within GFC all serving a purpose:
- **Forecast**: This is where the user builds a forecast
- **Discussion**: This is where the user can build a text based discussion to go along with their forecast
- **Monitor**: Once a user finishes their forecast they can monitor their forecast, this allows them to watch the latest radar, satellite, reports, and alerts while also viewing their forecast.
- **Verification**: This allows the user to view their forecast and reflect on it's performance and find ways to learn and grow in their skills

## Premium Model

GFC does have a premium tier powered by Stripe. The idea behind premium is premium features are behind premium. Meaning if a feature will cost me money to operate that feature (ex. cloud storage) then that is a premium feature. No, running on a VPS doesn't count, that's a expected expense in operating the app, premium is built to try to bite some of that VPS cost out.

If a feature is core, it's always free, no questions asked. If a feature is bonus and could cost money in just operating that feature, then it's in major premium conversations. Otherwise, default to free unless those conditions warrent.

## Message from the creator

GFC is an important product. In a sense it is my "baby" project where it is extremely important to me. It may not have a ton of users but in the users it has it leaves an impact in the knowledge and skill growth of the user. It's important that those things stay freely available always.

But this project is a learning experience for me as a developer. I'm a student, no not in CS, in meteorology. I've never built a application used by users, and in such a large codebase with such importance in good code before. There will be lots of testing, lots of experimentation, lots of questions, and lots of changes. It's important to be able to quickly adapt, but also keep me and the people developing on this acocuntable. There may be architecture questions and it's important to have an opinion, and push back if it isn't the right path. We aren't perfect, and it's always important to put the value of the product and the users first when developing.

## Maintaining the Project

GFC is open source. All the code is in the open. This is a decision by the owner as this is a project that should be available to everyone. It's a critical learning tool and also it's a project that sometimes the owner can't maintain himself but he doesn't have a team, so leaving it in the open to customize is important.

The rules regarding maintaining the project change all the time. If something seems off ask. Otherwise nowadays adding rules is outdated, it's important to keep building under the principles defined above. Always test your solutions, this isn't always static tests, but creating workflows and using tools to actually test the product (ex. browsers, computer use, playwright, etc.).

### Keep issue-driven PRs focused

For a PR tied to one GitHub issue, make only the changes needed to fix that issue and add focused regression coverage. Treat adjacent features, UI improvements, broad refactors, and general hardening as separate work. Do not add them to the PR. Create or use a separate GitHub issue for each valid follow-up, and link it from the review response. Include an adjacent change only when the target fix cannot be correct without it.

## Project Locations
- `.github/` - Github Resources (workflows, PR template)
- `docs/` - Documentation
    - `docs/guide/` - Human-readable guide for the owner. Visual, explanatory. Don't put agent rules here.
    - `docs/agents/` - Your docs: workflow, codebase map, testing, feature exposure, release ops.
    - `docs/personal/` - A git ignored directory for local docs for the local maintainer. It may or may not exist but is the place for things like local plans, one time documents, and other documents not to be commited.
- `server/` - All backend code that runs on the VPS
- `src/`
    - `src/components/` - All the different components used in GFC

Anything else I can trust you to find what you need. The codebase isn't too hard to navigate.

## Agent Quick Rules

Read [`docs/agents/README.md`](docs/agents/README.md) for the index; load only what your task needs.

- **pnpm only.** Never `npm`/`yarn` for dependencies.
- **Versions**: User-facing release labels are flat (`v2`, `v2.1`). Pad package and tag semver with a trailing `.0` (`2.0.0`, tag `v2.0.0`); the patch slot stays `0`. Beta tags use `v<base>-beta.N`; the counter restarts at 1 for each new base version (`v3.0.0-beta.1`). Production uses `stable/2.x`; hotfix labels use `v2.1`. Terms and Privacy versions are independent flat integers.
- **Branches**: PRs target `main`. Production lives on `stable/X.x`; hotfixes branch from the current stable line. Use Conventional Commits.
- **Issues**: start from a template in `.github/ISSUE_TEMPLATE/` (blank issues are off). Every PR and issue states its scope; out-of-scope work goes in a separate issue: [`docs/agents/workflow.md`](docs/agents/workflow.md).
- **Every PR** declares exactly one `Changelog-Impact: beta|hotfix|none` (CI-enforced). See [`docs/agents/workflow.md`](docs/agents/workflow.md).
- **Feature flags** fail closed; one registry, `pnpm flags`: [`docs/agents/feature-exposure.md`](docs/agents/feature-exposure.md).
- **Where code goes**: [`docs/agents/codebase.md`](docs/agents/codebase.md) and the `README.md` in the target folder.
- **Releases/deploys**: beta is free to start; ask the owner before a production release. No staging. [`docs/agents/release-ops.md`](docs/agents/release-ops.md).
- **Validate**: `pnpm run typecheck`, `pnpm run lint`, focused `pnpm test --runInBand <path>`, `pnpm run build`; exercise UI changes in a real browser.
- **Traps and lookups**: [`docs/agents/ci-and-gotchas.md`](docs/agents/ci-and-gotchas.md), [`docs/agents/reference.md`](docs/agents/reference.md).
- **Docs**: update the relevant doc in the same PR as the change. Don't add point-in-time plan/investigation/release-note docs; use the issue or PR.
