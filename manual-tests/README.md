# Manual tests

Scripted checks that a developer runs by hand against a local Infisical and a real third-party service, such as a GitLab project.
CI never runs them, because they need personal credentials and an external account.

Each check lives in its own folder, grouped by product area (for example `secret-syncs/gitlab-variable-expansion/`).
Its README says what it covers, what it needs and how to run it.

These differ from the automated suites:

| Suite | What it is |
|---|---|
| `backend/e2e-test/` | In-process Vitest against a bootstrapped backend |
| `tests/` | Go blackbox suite against Infisical in Docker |
| `e2e/` | Playwright smoke suite against gamma that gates prod deploys |
| `manual-tests/` | Hand-run checks against local Infisical and a real external service |

Keep credentials out of these folders. Pass them through environment variables, and gitignore any state files, screenshots and `node_modules/`.
