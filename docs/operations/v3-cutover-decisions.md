# v3 cutover decisions

Decided by the maintainer on 2026-12-22.

- **Account deletion (#2286):** Clerk owns account deletion. The `user.deleted` webhook is the only path, and the Worker gets no deletion route.
- **Old clients (#1925):** at cutover, old cloud features are blocked with a please-update prompt. No old server is kept running. GFC is a web app and the cutover is fresh by choice, so old-client handling stays simple.
- **`stable/2.x` (#1925):** end of life 30 days after v3 releases.
- **Passwords (#1913):** Firebase password hashes are not imported. User communications must say clearly that people need to get back into their accounts, and how.
