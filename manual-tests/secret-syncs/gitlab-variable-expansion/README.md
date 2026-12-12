# GitLab sync variable expansion: end-to-end checks

These scripts test the GitLab sync's `shouldExpandVariableReferences` option ("Expand variable references" in the UI).
They run against a local Infisical and a real GitLab project.
They cover the API, the v3 and v4 UIs, and a GitLab CI pipeline that shows whether GitLab actually expanded `$` in the synced values.

## Results

Recorded on 2026-12-12 against the local dev stack and a gitlab.com project.

| # | Area | Test case | Expected | Result |
|---|---|---|---|---|
| U1 | Backend unit | `gitlab-sync-fns.test.ts`: project and group scopes, create, update and leave-alone cases | 12 pass | ✅ 12/12 |
| U2 | Frontend unit | `gitlab-sync-destination-schema.test.ts`: an old sync config keeps the field unset | 2 pass | ✅ 2/2 |
| U3 | Static | `type:check` in backend and frontend | No errors | ✅ |
| A1 | API create | Create a sync with `shouldExpandVariableReferences: false` | Saved as false, GitLab vars `raw=true` | ✅ |
| A2 | API create | Create a sync with `true` | Saved as true, vars `raw=false` | ✅ |
| A3 | API create | Create a sync without the field | Field not saved, vars `raw=false` (GitLab default) | ✅ |
| A4 | API update | Change an existing sync from false to true | All existing vars change to `raw=false` | ✅ |
| A5 | API update | Change it back from true to false | All existing vars change to `raw=true` | ✅ |
| A6 | Old syncs | Set `raw=true` by hand on a var of the sync without the field, then change the secret value | New value synced, `raw=true` kept | ✅ |
| G1 | GitLab CI | Pipeline job using the expansion-on sync | `$HOST` expands to `example.com`, `p@ss$word$123` becomes `p@ss23` | ✅ |
| G2 | GitLab CI | Jobs using the expansion-off, v3-created and v4-created syncs | Values print exactly as stored | ✅ |
| G3 | GitLab CI | Job using the sync without the field | Hand-set `API_URL` stays literal, `DB_PASSWORD` still expands | ✅ |
| V3-D1–3 | v3 details page | "Expand Variable References" value for on, off and no-field syncs | Yes / No / Yes | ✅ |
| V3-E1 | v3 edit | Open the sync without the field | Toggle shows on, Save is disabled with no changes, field stays unset | ✅ |
| V3-E2 | v3 edit | Turn the toggle off on the expansion-on sync and save | Saved as false, vars change to `raw=true` | ✅ |
| V3-E3 | v3 edit | Reopen that sync | Toggle shows off, turning it on and saving gives true and `raw=false` | ✅ |
| V3-E4 | v3 edit | Open the expansion-off sync | Toggle shows off | ✅ |
| V3-C1 | v3 create | Toggle default in the create wizard | On | ✅ |
| V3-C2 | v3 create | Review step after turning the toggle off | Shows "No" | ✅ |
| V3-C3 | v3 create | Submit the wizard | Saved as false, GitLab vars `raw=true` | ✅ |
| V4-D1–4 | v4 details page | Value for the on, off, no-field and v3-created syncs | Yes / No / Yes / No | ✅ |
| V4-E1 | v4 edit | Open the sync without the field and save with no changes | Switch shows on, field stays unset, hand-set `raw=true` kept | ✅ |
| V4-E2 | v4 edit | Turn the switch on for the expansion-off sync and save | Saved as true, vars change to `raw=false` | ✅ |
| V4-E3 | v4 edit | Reopen and turn it off | Switch shows on, saved as false, vars change to `raw=true` | ✅ |
| V4-C1 | v4 create | Switch default in the create sheet | On | ✅ |
| V4-C2 | v4 create | Review step after turning it off | Shows "No" | ✅ |
| V4-C3 | v4 create | Submit the sheet | Saved as false, vars `raw=true` | ✅ |

The group scope is covered only by the unit tests (U1).

## Files

| File | Covers |
|---|---|
| `setup.mjs` | Creates the Infisical project, secrets, GitLab connection and the three API syncs, then records their ids in `.state.json` |
| `api-tests.mjs` | A1–A6 |
| `ui-v3-tests.mjs` | V3-D, V3-E and V3-C (Playwright) |
| `ui-v4-tests.mjs` | V4-D, V4-E and V4-C (Playwright) |
| `pipeline-tests.mjs` | G1–G3. Commits `.gitlab-ci.yml` to the GitLab project and runs a pipeline |
| `lib.mjs`, `ui-lib.mjs` | Shared helpers |

## Prerequisites

1. Start the local stack from the repo root and wait for http://localhost:8080 to load.

   ```powershell
   Copy-Item .env.dev.example .env
   docker compose -f docker-compose.dev.yml up --build -d
   ```

   On Windows with `core.autocrlf=true`, the backend container exits with `exec /app/dev-entrypoint.sh: no such file or directory`.
   Convert `backend/dev-entrypoint.sh` to LF line endings and rebuild the backend to fix it.

2. Bootstrap the instance. This creates the admin user, an org and an admin machine identity, and prints the identity's token.
   Then sign in once at http://localhost:8080 and finish the setup wizard.

   ```powershell
   $body = @{
     email = "admin@infisical.local"
     password = "<password>"
     organization = "Local Test Org"
   } | ConvertTo-Json
   (Invoke-RestMethod -Method Post http://localhost:8080/api/v1/admin/bootstrap -ContentType application/json -Body $body).identity.credentials.token
   ```

3. Create a scratch GitLab project and a project access token with the `api` scope and the Maintainer role.
   The token is used for the Infisical GitLab connection and for reading variables and pipeline logs.
   The commands below use the `glab` CLI.

   ```powershell
   glab api -X POST projects -f name=infisical-gitlab-sync-test -f visibility=private
   '{"name":"infisical-local-sync","scopes":["api"],"access_level":40,"expires_at":"<yyyy-mm-dd>"}' | Set-Content token.json
   glab api -X POST projects/<project-id>/access_tokens -H "Content-Type: application/json" --input token.json
   Remove-Item token.json
   ```

   The GitLab project needs CI/CD with shared runners enabled for the pipeline tests.

## Running

Set the environment variables in the shell you run the tests from. Don't commit them.

| Variable | Value | Needed by |
|---|---|---|
| `INFISICAL_TOKEN` | Machine identity token from prerequisite 2 | setup, API, UI |
| `INFISICAL_PASSWORD` | Admin user's password | UI |
| `INFISICAL_EMAIL` | Admin user's email (default `admin@infisical.local`) | setup, UI |
| `INFISICAL_URL` | Default `http://localhost:8080` | all |
| `GITLAB_TOKEN` | Project access token from prerequisite 3 | all |
| `GITLAB_PROJECT_ID` | Numeric id of the GitLab project | all |
| `GITLAB_URL` | Default `https://gitlab.com` | all |

```powershell
cd manual-tests/secret-syncs/gitlab-variable-expansion
npm install
npx playwright install chromium

$env:INFISICAL_TOKEN = "<identity token>"
$env:INFISICAL_PASSWORD = "<admin password>"
$env:GITLAB_TOKEN = "<project access token>"
$env:GITLAB_PROJECT_ID = "<project id>"

npm run setup
npm test
```

`npm test` runs the suites in this order. You can also run each one by itself.

```powershell
npm run test:api
npm run test:ui:v3
npm run test:ui:v4
npm run test:pipeline
```

Each check prints `PASS` or `FAIL` with its id from the results table, and the script exits non-zero if any check fails.
Set `$env:HEADED = "1"` to watch the browser.
The UI tests save screenshots to `screenshots/`, and a failed UI check also saves `screenshots/FAILED-<id>.png`.

Run the unit tests and type checks starting from the repo root.

```powershell
cd backend
npx vitest run --config vitest.unit.config.mts src/services/secret-sync/gitlab
npm run type:check
cd ../frontend
npx vitest run src/components/secret-syncs/forms/schemas/gitlab-sync-destination-schema.test.ts
npm run type:check
```

## Notes

- G3 relies on A6, which sets `raw=true` by hand on `API_URL` in the `legacy-unset` scope. Run `test:api` before `test:pipeline`.
- A6 gives `API_URL` a new value on every run, so each run proves a fresh update reached GitLab.
- The API tests reset the expansion-on and expansion-off syncs to their starting values first, so reruns are safe.
- The UI tests delete the `gitlab-ui-created` and `gitlab-v4-created` syncs from the previous run (with their GitLab variables) and create them again.
- Each sync writes to its own GitLab environment scope (`expand-on`, `expand-off`, `legacy-unset`, `ui-created`, `v4-created`), so the syncs never touch each other's variables.
- `.state.json`, `screenshots/` and `node_modules/` are ignored by git.
- The v4 UI is opt-in. The scripts turn it on by setting localStorage `v4-app` to `on`. Do the same in your browser to see v4.
