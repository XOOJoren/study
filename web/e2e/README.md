# End-to-end scenarios

A real browser (Google Chrome, driven by Playwright) walks through the use cases of the
[design memo](../../docs/design-memo.md) against the **real running app**: the Go server,
PostgreSQL and the React app. Nothing is mocked, and the data is the **live database**, not seeded
placeholder accounts. The scenarios that must be refused are included (story #19, criterion T2).

## Run them

PostgreSQL must be running (`docker compose -f db/compose.yaml up -d`) with its migrations applied.
Then, from `web/`:

```sh
E2E_DATABASE_URL='postgres://member_app:<app password>@127.0.0.1:5433/member_portal?sslmode=disable' npm run e2e
```

That one command starts the Go server and the Vite dev server by itself (on ports 8090 and 5174,
so a running dev setup on 8080 and 5173 is not touched), runs the scenarios and stops both servers.

| Variable | Meaning |
| --- | --- |
| `E2E_DATABASE_URL` | Required. The `member_app` role on the database to run against, the live development database included. |
| `E2E_API_PORT`, `E2E_WEB_PORT` | Optional. Defaults 8090 and 5174. |
| `E2E_BROWSER` | Optional. Default `chrome` (the installed Google Chrome). `chromium` uses the one from `npx playwright install chromium`. |

The browser is Chrome only; Firefox and Safari are out of scope.

## The live database stays untouched

The scenarios do not use the seeded placeholder accounts, and they never wipe a table. Each run:

1. makes its own two accounts, an Admin and a Member, with emails like
   `e2e-<run>-admin@e2e.invalid` and `e2e-<run>-member@e2e.invalid`, display names `E2E Admin <run>`
   and `E2E Member <run>`, and random passwords (a real bcrypt hash is stored, so the Go server
   checks them like anyone's);
2. before every scenario removes those accounts and creates them again as new, so a scenario never
   depends on an earlier one (a renamed member or an open session does not carry over);
3. at the end removes them, and prints how many other accounts and sessions the database had before
   and after.

The only rows the suite creates, changes or deletes are accounts whose email matches
`e2e-%@e2e.invalid` (and their sessions). Every other account is left exactly as it is; the one
other read is a count of them, before and after. The Go server is started fresh for each run, so its
in-memory sign-in limit (S14) also starts empty.

## Scenarios

| Scenario | Follows |
| --- | --- |
| A Member signs in, sees their own profile, signs out, and Back shows no member data | UC1, UC3, UC2, U6 |
| An Admin signs in and opens the member list | UC1, UC4 |
| An Admin edits a member, and the change shows in the list (and after a reload) | UC5 |
| Refused: a wrong password shows the generic message, nobody is signed in, and an unknown email gets the same message | UC1 |
| Refused: a visitor who is not signed in opens `/members`, is sent to sign in, and returns after signing in as an Admin | UC4, U1 |
| Refused: a Member opens `/members`, sees "Not allowed", and the member list is never requested | UC4, U3 |
| Refused: an Admin tries to change their own role (the screen locks it, and the API answers 403), and is still an Admin | UC6, R1 |

## The refused scenarios fail when the protection is removed

Checked by hand by breaking the protection on purpose, running only that scenario against the live
database, and restoring the file:

| Protection removed | Scenario that failed | Failure |
| --- | --- | --- |
| `service.go`: the check that an Admin cannot change their own role (R1) | "an Admin tries to change their own role" | expected 403, received 200 |
| `RequireAdmin.tsx`: the guard that keeps a Member off the Admin screens | "a Member opens /members" | the member list was requested for a Member |

Only the web guard is tested by the Member scenario: the screen hides the list before it asks the
API, so that scenario would still pass if only the server policy were removed. The Go API tests
(`members_test.go`) are the level that proves the server refuses a Member, one level down.

## Files

- `scenarios.e2e.ts`: the scenarios.
- `support.ts`: this run's accounts, the reset before each scenario, and small database checks.
- `global-setup.ts`: the run id and random passwords, the first reset, and the cleanup at the end.
- `../playwright.config.ts`: browser, ports and how the two servers are started.
