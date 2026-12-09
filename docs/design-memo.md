# Design Memo: Member Web App

**Author:** Joren | **Date:** 2026-10-09 (Day 1) | **Last updated:** 2026-11-03 | **Revision:** 10 (brings the memo in line with the work after the 2026-10-16 merge: rule R3 for PR #42, the real test names, what is still in open PRs, the delivery state; R2 is 9 hours and ids are integer; revision 9 answered @XOO-Daniel's approval) | **Status:** Revision 9 approved by @XOO-Daniel on 2026-10-13; PR #1 is still open | History of revisions 1 to 9: the commits of PR #1. A new use case or rule needs a written "yes" from @XOO-Daniel or @XOO-Markrey, on the PR or on #15, before it is built.

The core is sections 1 to 10. Appendix A is the security test plan, including URL tampering. Appendix C holds the detail moved out of the core in revision 9 (Appendix B was removed in revision 6).

## 1. Goal and scope

A small members-only web app. Anyone not signed in sees only the login page. There are two roles, Member and Admin. An Admin sees the member list and edits member details; as stretch work an Admin can also soft-delete, restore and permanently delete members, and add users.

- **Core, in this order:** sign in and sign out (UC1, UC2; PR #34), roles and own profile (UC3; story #17, PR #35), the member list (UC4; story #18, PR #37), edit a member and change a role (UC5, UC6; PR #33), with tests and the security tests of Appendix A. These PRs, and the end-to-end scenarios (story #19, PR #38), were merged into `main` on 2026-10-16.
- **Stretch, after the core:** soft delete, restore, permanent delete (UC7 to UC9, R6; PR #33) and Add user (UC10; PR #23), also merged on 2026-10-16.
- **Out of scope:** self-registration, password reset, email, social login, TLS, a retention policy for deleted data, an audit log, an API for third parties. Accounts come from a seed script and, as stretch work, from Add user.

## 2. Use cases

UC1 to UC3 are for Member and Admin, the rest for Admin only. Unless a row says more, a refused request is: not signed in 401, a Member 403, a missing CSRF token on a change 403; nothing changes. Full table: Appendix C.1.

| ID | Use case | Also refused |
| --- | --- | --- |
| UC1 | Sign in with email and password | Wrong password or unknown email: the same 401, no session |
| UC2 | Sign out; the session ends on the server | The old cookie: 401 |
| UC3 | View own profile (landing page after sign in) | Not signed in: 401 |
| UC4 | View the member list | A Member: 403 |
| UC5 | Edit a member's name or email (own too; not your own role, R1) | Invalid 400; duplicate email 409 |
| UC6 | Change a member's role | Your own role: 403 |
| UC7 (stretch) | Soft-delete a member: they leave the list, cannot sign in, their sessions end | Your own account (R5) 403; unknown 404 |
| UC8 (stretch) | Restore a deleted member | Not deleted 404 (the email stays theirs while deleted, R3) |
| UC9 (stretch) | Permanently delete a soft-deleted member | An active member 404 |
| UC10 (stretch) | Add a member with a first password the Admin chooses (12 to 72 bytes, only its hash is stored) | Invalid field 400 naming it; email used, a deleted member's included, 409 |

**Rules** (full text: Appendix C.2). **R1** an Admin cannot change their own role, so an Admin always exists; two Admins acting on each other at once are handled by row locks. **R2** a session lasts 9 hours (absolute; the 09:00-18:00 workday including the break) and ends on sign out. **R3** email is unique ignoring case among all members, soft-deleted ones included, until a permanent delete (PR #42, pending approval), never empty or padded, and a display name is never only whitespace (database constraints); any email domain is allowed. **R4** the role is read from the database on every request. **R5** (stretch) an Admin cannot delete their own account; a soft delete ends the member's sessions in one transaction. **R6** (stretch) only a soft-deleted member can be permanently deleted, and it cannot be undone. UC3 was my addition; the review confirmed it (section 10).

## 3. Stack and why

**React, TypeScript and Tailwind** for the screens: typed API responses, escaping by default (the main XSS protection), one static stylesheet so a strict CSP is possible. **Go with `net/http`** for a small JSON API with explicit layers and few dependencies. **PostgreSQL** for constraints as the last line of defence and transactions for the role rules. The browser sees one origin, so no CORS is needed.

**Versions:** Go 1.26, PostgreSQL 18.6, Node 20.19 or newer (setup guide: PR #14). **Hosting:** one Go binary and PostgreSQL on a Linux server, no Apache; Go will serve `/api` and the built React files (not built yet, section 9). Server details from @XOO-Daniel are still open (asked for by 2026-10-14, not received as of 2026-11-03). **No TLS, by decision:** the app runs over plain HTTP because the server is only for the exercise; the `Secure` cookie flag is set only over HTTPS (section 7). More: Appendix C.3.

## 4. Data model (PostgreSQL)

`users`: `id` (integer, generated by the database), `email` (unique on `lower(email)` over every row, deleted ones included; migration 0004, PR #42), `display_name`, `password_hash` (bcrypt), `role` (member or admin), `created_at`, `updated_at`, `deleted_at`, `deleted_by` (integer, the Admin's `users.id`), with checks that the email is not empty or padded and the name is not blank. `sessions`: `id` (random 32 bytes), `user_id` (integer FK, `ON DELETE CASCADE`), `csrf_token`, `created_at`, `expires_at`.

Soft delete keeps the row and its email, so nobody else can take the email and a restore always works; a permanent delete frees it (PR #42). Every query that reads users ignores deleted rows. Passwords are only bcrypt hashes, never logged. Sessions are opaque server-side IDs, not JWTs, so sign out and role changes take effect at once. The app connects with a least-privilege role; migrations use another. Two choices (unhashed session IDs, expired sessions never deleted) are accepted gaps (section 10; Appendix C.4).

## 5. Layers

```
React SPA -> HTTP JSON API (internal/httpapi) -> Application (internal/service) -> Data (internal/store) -> PostgreSQL
 screens      authenticate, gate, CSRF, headers     use cases, validation, authorization   parameterized SQL
```

Each layer talks only to the next. **UI** shows screens and calls the API; it decides no access. **API** turns JSON, cookie and CSRF into a user and a status code, with no rules or SQL. **Application** holds the use cases, validation and the policy; it knows nothing of HTTP or SQL. **Data** runs parameterized SQL with `pgx` in transactions and decides nothing about who may do what.

Endpoints: `POST /api/login`, `POST /api/logout`, `GET /api/me`, `GET /api/members` (also `?status=deleted`), `POST /api/members`, `PATCH`, `DELETE` and `POST .../restore` on `/api/members/{id}`, and `DELETE /api/members/{id}/permanent`. There is no endpoint for one member (Appendix C.8). Screen URLs: Appendix A.

## 6. Where authorization is checked

**The application layer is the authority.** Every service method that reads or changes members takes the acting user and calls one policy function (`can(actor, action)`) first. The API layer supports it: middleware turns the cookie into a user (401 if missing or expired) and a role gate refuses early with 403. The gate is defence in depth: if a handler forgot it, the service would still refuse. React guards and hidden links are cosmetic, never relied on.

## 7. Safeguards

- **Passwords:** bcrypt; a generic sign-in error; `password_hash` in no response.
- **Session:** random ID from `crypto/rand`; cookie `HttpOnly`, `SameSite=Lax`, `Secure` over HTTPS; server-side expiry (R2).
- **Sign in:** JSON only (415), 4 KB body, unknown fields 400; every failure does one bcrypt check and returns the same 401.
- **CSRF:** every change carries an `X-CSRF-Token` header matching the session's token.
- **Input and output:** validated in the service; parameterized SQL; React escaping; a CSP header; `no-store` on authenticated replies; generic errors, detail only in the log. Full list: Appendix C.5.

## 8. Tests mapped to use cases

Go service and API tests (against a test database), Vitest frontend tests and Playwright end-to-end tests, refused cases included. Test rows: Appendix C.6. Abuse cases S1 to S18 and URL tests U1 to U11: Appendix A.

## 9. Delivery plan

One branch and PR per feature, merged with merge commits. PR states are in GitHub and the epic (#15). The memo was not merged before the code, and PRs merged together on 2026-10-12 were reverted in #27 (Appendix C.7).

**Working rule.** A new use case or rule needs a written "yes" from @XOO-Daniel or @XOO-Markrey, on the PR or on #15, before it is built.

**Stack decision (2026-10-13, @XOO-Daniel), done.** #34 was not rebased onto main or force-pushed; the stack #32, #33, #34 merged in that order on 2026-10-16, followed by #35, #37, #38 and #23 (`main` at b3eb1c0). UC7 to UC9 stayed in #33.

**Where it stands (2026-11-03).** Merged: the core, UC7 to UC10 and the end-to-end scenarios (section 1). Not done yet: Go serving the React files, `docs/security-test-results.md`, the presentation (#20). Open PRs: #24 (scaffold review follow-ups: migrations outside Docker, Node pin, the S7 lint rule, server timeouts), #42 (R3, issue #41), #44 (password rule under the field, issue #43), #40 (design documents, issue #39) and #1 (this memo).

**Seed passwords.** The seed creates the first Admin and Member. A password comes from `SEED_ADMIN_PASSWORD` or `SEED_MEMBER_PASSWORD` (12 to 72 bytes) or is generated and printed once to standard output; only its hash is stored and no password is in the repo. On the server the environment variables are used; the printed one is for a hand run on a developer machine (section 10).

## 10. Risks and open questions

**Most likely to break:** the UC5/UC6 rules (self-role check and role change in one transaction, two Admins at once), session expiry, and the CSRF handshake. Mitigation: policy tests, a race test, an injectable clock, abuse cases S4, S5, S9.

**Accepted gaps** (decisions for this exercise):

- There is no idle timeout, only the absolute 9 hours (R2).
- Users cannot change their own password, and with UC10 the Admin knows the first one.
- Changing a member's email does not end their sessions.
- The seed prints a generated password to standard output; on the server the environment variables are used.
- Session IDs are stored unhashed, so a leaked database would make every unexpired session usable (Appendix C.4).
- Expired session rows are never deleted (`DeleteExpiredSessions` exists; nothing calls it).
- There is no TLS (section 3).

**Known differences from `main`** (2026-11-03; each closes when its change is in a PR and merged):

- Ids are integer (migration 0005) and R2 is 9 hours (migration 0006 and `SessionLength`); both are local changes in no PR yet, so `main` still has bigint ids and 8 hours. With integer ids, the Go handler still parses an id as 64-bit (`httpapi/members.go`), so an id above 2147483647 gets 500 instead of 404; the 0005 PR should parse 32-bit and test that id.
- R3 including deleted members (section 2) is PR #42, not merged.
- The Node pin, `MIGRATOR_DATABASE_URL` and the S7 lint rule (Appendix C.3, S7) are PR #24, not merged.

**Questions for @XOO-Daniel,** answered by @XOO-Markrey on 2026-10-12 and confirmed as his by @XOO-Daniel on 2026-10-13: (1) PostgreSQL, Docker, Go version? Go 1.26, PostgreSQL 18.6, a Linux server, no TLS. (2) A Member profile page (UC3)? Yes. (3) Refuse self-demotion (R1)? Yes, if two simultaneous demotions are handled (Appendix C.2). (4) A small `chore/scaffold` PR first? Yes. (5) Apache? No (Appendix B was dropped).

## Appendix A: Security test plan

**Must-have and stretch.** The list below is large for one week, so it is split. Must-have for the presentation, because together they prove the role boundary and the session: S1, S2, S4, S5, S9 and S10. The rest are done when time allows, in the order of the delivery plan, and each one that is not done is written down as a known gap in `docs/security-test-results.md`. S12 and S14 are stretch.

**Approach.** Four kinds of checks: (1) automated tests that run on every change, (2) end-to-end abuse-case tests, (3) static analysis and dependency scans, (4) manual and scanner probes against my own local instance only. The chain is use case, then abuse case, then test, then recorded result. Each security test is written in the same PR as the feature it protects, so every PR shows its refused cases. Changing the URL by hand is one of the attacks tested, so URL tampering has its own abuse cases (U1 to U11) after the table.

| ID | Threat | Use case | How it is tested | Pass condition |
| --- | --- | --- | --- | --- |
| S1 | Member calls the admin API directly | UC4 to UC8 | API test signs in as Member and calls `GET /api/members`, `PATCH`, `DELETE` and the restore endpoint of `/api/members/{id}`; repeated by hand with `curl` | 403, no member data in the body, database row unchanged |
| S2 | Anonymous calls a protected API | UC3 to UC8 | Table-driven API test over every route with no cookie | 401 on every route except `POST /api/login` |
| S3 | Forged or tampered session cookie | all | Send random, truncated and modified session IDs | 401, no stack trace or SQL in the body |
| S4 | Expired or signed-out session replayed | UC2, R2 | Move `expires_at` into the past with the injectable clock; sign out, then replay the old cookie | 401 both times |
| S5 | CSRF | UC2, UC5 to UC8 | State-changing request with no token, a wrong token, and a token from another session | 403, database unchanged |
| S6 | SQL injection | UC1, UC5 | Payloads such as `' OR '1'='1` and `'; DROP TABLE users;--` in email, display name and the `{id}` path | Treated as data (400 or 401), tables intact; `gosec` finds no string-built query |
| S7 | Stored XSS | UC4, UC5 | Save the display name `<img src=x onerror=alert(1)>`; component and Playwright tests check it appears as text | Rendered as text, no dialog; the ESLint rule that forbids `dangerouslySetInnerHTML` passes on every lint run (ESLint's `no-restricted-syntax`, because `react/no-danger` from `eslint-plugin-react` does not support ESLint 10 yet; the rule is in PR #24, not merged) |
| S8 | Mass assignment (extra fields) | UC5, UC6 | `PATCH` with unknown fields such as `password_hash` or `id` | 400 from the strict decoder, database unchanged |
| S9 | Self-demotion and lockout | UC6, UC7, R1, R5 | Admin sends their own role as `member`; also demoting the other Admin while one Admin remains; an Admin deletes their own account | Own role and own account: 403 and unchanged; at least one active Admin always remains |
| S10 | Credential exposure | UC1, UC4 | Inspect every API response and the server log for `password_hash` or plain passwords; check stored hashes start with the bcrypt prefix `$2` | None found; all hashes are bcrypt |
| S11 | Weak cookie or headers | UC1 | Go test of the `Set-Cookie` flags; `curl -sI` against the API and the served app | `HttpOnly`, `SameSite`, `Secure` over HTTPS; CSP, `nosniff`, referrer policy and `frame-ancestors` present |
| S12 | CORS misuse | all | Request with a foreign `Origin` header, including a preflight | No `Access-Control-Allow-Origin` returned, never `*` with credentials |
| S13 | Error leakage | all | Malformed JSON; stop PostgreSQL during a test | Generic error body; detail only in the server log |
| S14 | Brute-force login (stretch) | UC1 | N wrong passwords from one client | 429 with `Retry-After` after the threshold, correct login works after the cool-down. Threshold (written after the code): 5 wrong passwords for one email or 20 from one address within 15 minutes of the first; only wrong passwords count and a success clears the email's count. Each attempt is counted before the password check, so sign-ins sent at the same moment cannot get past the limit (4cd64ba) |
| S15 | Excess database privileges | data | Connect as the app role and try `CREATE TABLE` and `DROP TABLE` | Permission denied |
| S16 | A deleted member keeps access, or is told apart from a wrong password | UC1, UC7, R4 | Soft-delete a member, then replay their old session cookie and sign in with their correct password; compare the sign-in reply with a wrong-password reply | Old cookie: 401 on the next request. Sign in: the same status and body as a wrong password, so deleted accounts cannot be discovered |
| S17 | Permanent delete reaches an active member, or without Admin or CSRF | UC9, R6 | Call `DELETE /api/members/{id}/permanent` for an active member, as a Member, with no cookie, with no and a wrong CSRF token, for a missing id and for `abc` | 404 for an active or missing member and the row is unchanged; 403, 401, 403, 404, 400 for the others; no row is removed in any of them |
| S18 | A padded email or a blank display name is stored through Add user, the seed or a direct query | UC10, R3 | Add user with a padded email and with a blank name; a direct `INSERT` as the app role | The API answers 400 on the field; the database refuses a direct insert (`users_email_clean`, `users_display_name_not_blank`); no row is added. An email from any domain is accepted (no domain rule) |

### URL tampering and URL changes (U1 to U11)

**Approach.** The browser shows screen URLs handled by a client-side router (React Router). Those are separate from the `/api/...` URLs in section 5, which return JSON and never a screen. The router decides what the user sees, but only for convenience: the API decides what the user may do, so every route guard below is backed by a server check. A URL changes in two ways: the app changes it (a redirect after sign in or sign out) or the user changes it (typing in the address bar, following a link, pressing Back). Both are specified and tested here. The "Not allowed" screen for a Member is a design decision, chosen so the refusal is visible and testable.

#### Screen URLs

| URL | Screen | Use case | Who may see it | If not allowed |
| --- | --- | --- | --- | --- |
| `/` | Redirect only | n/a | anyone | Signed in: `/profile`. Not signed in: `/login` |
| `/login` | Login form | UC1 | Not signed in | Already signed in: redirect to `/profile` |
| `/profile` | Own profile | UC3 | Member, Admin | Not signed in: `/login?next=/profile` |
| `/members` | Member list | UC4 | Admin | Member: "Not allowed" screen at the same URL, no member data requested. Not signed in: `/login?next=/members` |
| `/members/:id/edit` | Edit form (name, email, role) | UC5, UC6 | Admin | Member: "Not allowed" screen. Unknown or invalid `:id`: "Not found" screen |
| anything else | "Not found" screen | n/a | anyone | n/a |

#### What happens when the URL changes

| # | Situation | URL change | Behaviour and why |
| --- | --- | --- | --- |
| 1 | Sign in succeeds | `/login` to `/profile`, or to the `next` target | Goes to `next` only if it passes the check in rule 3 below, otherwise `/profile` |
| 2 | Sign in fails | stays `/login` | Same generic error for wrong password and unknown email (UC1) |
| 3 | Sign out | any URL to `/login` | The SPA clears its in-memory state and the server deletes the session (UC2) |
| 4 | Back button after sign out | `/login` back to a protected URL | The screen re-checks `GET /api/me`, gets 401 and returns to `/login`; `no-store` stops cached member data being shown |
| 5 | Not signed in opens a protected URL (deep link or bookmark) | `/members` to `/login?next=/members` | The app calls `GET /api/me`, gets 401, redirects; after sign in it returns to `/members` |
| 6 | Member types `/members` or `/members/1/edit` | stays on that URL | "Not allowed" screen; the API would also return 403, so nothing is loaded even if the guard is bypassed |
| 7 | Admin types a missing id such as `/members/99999` | stays | "Not found" screen: the member is not in the list the screen loaded (there is no single-member endpoint, section 5) |
| 8 | Admin types a malformed id such as `/members/abc` | stays | "Not found" screen without any API call for it; a `PATCH` with a malformed id gets 400 from the Go handler before any SQL runs |
| 9 | Session expires while on a page | `/members/2/edit` to `/login?next=/members/2/edit` | The next API call returns 401, so the app redirects and nothing is saved; unsaved form input is lost (accepted) |
| 10 | Signed-in user opens `/login` | `/login` to `/profile` | Avoids a second login form while signed in |
| 11 | Page refresh or deep link | any screen URL | The server returns `index.html` for any path that is not a file and not under `/api`, so the router can handle it; an unknown `/api/...` path returns JSON 404, never `index.html` |
| 12 | Link to another site or a tampered `next` | `/login?next=https://evil.example` | Ignored; the user lands on `/profile` (open redirect protection, rule 3) |

**URL rules.**

1. Screen guards improve the experience only; the API and service checks (section 6) are the authority.
2. No password, session ID or CSRF token ever appears in a URL or query string, because URLs leak through browser history, server logs and the `Referer` header. The session is a cookie and the CSRF token is a header; the referrer policy limits what is sent anyway.
3. The `next` value is accepted only if it starts with a single `/`, its second character is not `/` or `\`, and it matches a known screen URL. Anything else is ignored.
4. IDs in URLs give no extra access: `/members/:id/edit` is Admin-only at both the screen and the API, and `GET /api/me` ignores any id and returns the signed-in user only.
5. Authenticated API responses carry `Cache-Control: no-store`, so Back and Forward cannot show another session's data.

#### URL tests

| ID | Scenario | Level | Pass condition | Traces to |
| --- | --- | --- | --- | --- |
| U1 | Not signed in, open `/members` in the address bar | e2e | Redirected to `/login?next=/members`; no admin data in the page; the API returned 401 | UC4, S2 |
| U2 | Sign in with `next=/members` as Admin, then as Member | e2e | Admin lands on `/members`; Member sees "Not allowed" | UC4, S1 |
| U3 | Member types `/members` and `/members/1/edit` | e2e, component | "Not allowed" at the same URL; no member data rendered; any API call made returned 403 | UC4, UC5, S1 |
| U4 | Admin opens `/members/99999` and `/members/abc` | component, API | "Not found" screen, no crash (component test); `PATCH` with an unknown id returns 404 and with a malformed id 400 (API test) | UC5 |
| U5 | `next` set to `https://evil.example`, `//evil.example`, `/\evil.example`, `javascript:alert(1)` | component (table-driven) | After sign in the user lands on `/profile`, never on another site | UC1 |
| U6 | Sign out, then press Back | e2e | The login screen shows or the user is returned to it; no member data visible; `GET /api/me` returns 401 | UC2, S4 |
| U7 | Session expires on `/members/2/edit`, then Save | e2e | 401, redirect to `/login?next=/members/2/edit`, database unchanged | UC5, S4 |
| U8 | Refresh on `/profile` while signed in; request `/api/nope` | API, e2e | `/profile` loads the app; `/api/nope` is JSON 404, not HTML | UC3 |
| U9 | Signed-in user opens `/login` | component | Redirected to `/profile` | UC1 |
| U10 | Record every request URL and navigation during the use-case flows | e2e | None contains the session cookie value, a CSRF token or a password | UC1, S10 |
| U11 | Authenticated API responses | API | `Cache-Control: no-store` is present | UC3, UC4, S11 |

**Static analysis and scans** (run before each PR is merged; commands and output go in the PR under "How it was verified"):

- `go vet ./...` and `go test -race ./...`.
- `gosec ./...` for common Go security mistakes such as string-built SQL and weak crypto.
- `govulncheck ./...` for known vulnerabilities in dependencies, if the Go version in the environment supports it.
- `npm audit` for frontend dependencies, `tsc --noEmit` for types, ESLint with the `dangerouslySetInnerHTML` rule from S7.
- Secrets: `.env` is in `.gitignore`; `git grep` for keys and passwords before each PR.

**Manual and scanner probes** (my own local instance only, never anyone else's system):

1. A `curl` script that replays S1 to S5 against the running stack. It is also the live answer to "what happens if a Member calls the admin URL?" in the final presentation.
2. Browser DevTools check of the cookie flags and response headers.
3. An OWASP ZAP baseline scan against the local app; findings are triaged and each one is fixed, accepted with a reason, or recorded as a known gap.

**Recording results.** `docs/security-test-results.md` is a table of abuse-case ID, test name, result and date, filled in as each PR merges, so any S-number can be traced to a use case and a passing test.

**Not covered:** no penetration test, no load or denial-of-service testing, no TLS configuration testing beyond the headers, no third-party audit.

## Appendix C: Detail moved out of sections 1 to 10 (revision 9)

Everything here was in sections 1 to 10 of revision 8 and is copied unchanged, so the core stays short. Only two stale references are corrected (the setup guide is now PR #14, and the server details come from @XOO-Daniel).

### C.1 Use cases, in full

| ID | Actor | Use case | Must be refused |
| --- | --- | --- | --- |
| UC1 | Member, Admin | Sign in with email and password | Wrong password or unknown email: 401 with the same generic message, no session created |
| UC2 | Member, Admin | Sign out; the session ends on the server | The old cookie used after sign out gets 401 |
| UC3 | Member, Admin | View own profile (landing page after sign in) | Not signed in: 401 from the API, the app shows the login page |
| UC4 | Admin | View the member list | Member: 403. Not signed in or expired session: 401 |
| UC5 | Admin | Edit a member's details (display name, email); an Admin may edit their own name and email, only their own role is locked (R1) | Member: 403. Invalid input: 400. Duplicate email: 409. Missing CSRF token: 403. In every case nothing changes |
| UC6 | Admin | Change a member's role | An Admin changing their own role (including demoting themselves): 403, role unchanged |
| UC7 (stretch) | Admin | Soft-delete a member: the row stays, the member leaves the list, cannot sign in, and their sessions end | Member: 403. Not signed in: 401. Missing CSRF token: 403. An Admin deleting their own account (R5): 403. A member that does not exist or is already deleted: 404. In every case nothing changes |
| UC8 (stretch) | Admin | Restore a deleted member, who can then sign in again | Member: 403. Not signed in: 401. Missing CSRF token: 403. A member that does not exist or is not deleted: 404. Their email now used by an active member: 409 (with PR #42 this cannot happen through the app, R3; the check stays as a safety net) |
| UC9 (stretch) | Admin | Permanently delete a member who is already soft-deleted: the row and its sessions are removed for good | Member: 403. Not signed in: 401. Missing CSRF token: 403. A member who is active, or does not exist: 404 (an active member must be soft-deleted first). In every case nothing changes |
| UC10 (stretch) | Admin | Add a member with a display name, an email, a role and a first password that the Admin chooses (12 to 72 bytes; the screen and its error message say "characters", which is the same for plain ASCII; PR #44 shows the rule under the field; only its bcrypt hash is stored and it is never sent back) | Member: 403. Not signed in: 401. Missing CSRF token: 403. An invalid field, including a malformed or padded email: 400 naming the field. An email any member already has, a soft-deleted one included (R3, PR #42): 409. In every case nothing is added |

### C.2 Rules, and how R1 and R5 hold at the same moment

- R1: an Admin cannot change their own role, so at least one Admin always exists and nobody is locked out.
- R2: a session expires 9 hours after sign in (absolute) and is deleted on sign out. Nine hours covers the 09:00-18:00 workday including the 1-hour break, so someone who signs in at the start of the day is not signed out before it ends.
- R3: email is unique, compared case-insensitively, among all members, soft-deleted ones included, until a permanent delete frees it (migration 0004, PR #42, pending approval). Until revision 10 it was unique among active members only, which let an Admin give a deleted member's email to someone else and then made that member impossible to restore (issue #41). An email is never empty and never starts or ends with whitespace, and a display name is never only whitespace; the database refuses anything else (`users_email_clean` and `users_display_name_not_blank`, migration 0003). **Any email address is allowed: there is no rule about its domain.** A primemanpower.jp-only rule (R7, with `users_email_domain`) was added in revision 7 and removed in revision 8 after the review; the service only checks that an email has a sensible shape.
- R4: the role is read from the database on every request, so a role change applies from the user's next request.
- R5 (stretch, UC7): an Admin cannot delete their own account, so at least one active Admin always exists and nobody is locked out; a soft delete ends every session of the deleted member in the same transaction.
- R6 (stretch, UC9): only a member who is already soft-deleted can be permanently deleted, so it is always a second, deliberate step after UC7. It cannot be undone, so the screen asks first and says so. The row and its sessions go in one transaction, and any `deleted_by` that pointed at the removed member is set to NULL in the same transaction (the record that those members were deleted stays; who did it is lost, which is accepted).

**How R1 and R5 hold when two requests arrive at the same moment.** Suppose A and B are both Admins and A demotes B while B demotes A. Each request passes the R1 check on its own, because the target is not the actor. What stops both from succeeding is the transaction: the service starts it by locking the actor's row and the target's row (`SELECT ... FOR UPDATE`, always in id order, so two requests cannot deadlock) and reading both again from the database. The second request waits for the first to commit, then sees that its actor is no longer an Admin (R4) and gets 403, so at least one Admin remains. UC7 uses the same lock and re-check, so two Admins deleting each other cannot leave nobody either. Test idea, next to S9: two goroutines run the mutual demotion 20 times against the test database; every round must have exactly one success and exactly one Admin left (`TestChangeRole_MutualDemotionRace`, written with the user-management code). **One endpoint, two actions.** `PATCH /api/members/{id}` carries UC5 and UC6, so the policy is asked per field: `edit_member` always, and `change_role` as well when the body has a `role`. A request that mixes an allowed change (the name) with a refused one (the Admin's own role) is refused as a whole with 403 and nothing changes, because the checks and the writes are one transaction. A role equal to the member's current role is not a change and is accepted. I kept one endpoint because the screen saves name, email and role together in one modal; a separate `PUT /api/members/{id}/role` was considered and not chosen, and the cost is the mixed-request rule above.

### C.3 Stack, versions and how it runs on the server

Trade-off: two codebases joined by an API contract, which is more setup for one week; I keep the API to a small set of endpoints (section 5) with matching TypeScript types. The browser sees one origin, because Go serves both `/api` and the built React files, so no CORS is needed.

**Versions.** Go 1.26 and PostgreSQL 18.6, as confirmed by @XOO-Markrey for this project; Node 20.19 or newer for the front end (Vite 8, ESLint 10 and jsdom 29 need it). The earlier plan to stay on Go 1.19 (the laptop's version) is dropped: the code uses the route patterns of Go 1.22 and later (`"GET /api/health"`), and the scaffold (PR #5) moved to Go 1.26. Go is pinned in `go.mod` (`go 1.26.0`); the Node pin (`engines` in `web/package.json` and `web/.nvmrc`) is in PR #24, not merged. The versions are listed in the setup guide (PR #14, `docs/project-setup.md`).

**How it runs on the server.** One Go binary and PostgreSQL on the Linux server, with no Apache or other web server in front. The Go binary serves `/api` and the built React files from the same origin; the single-page-app fallback (URL situation 11), the security headers and the cookie flags are all done in Go, and tested there. Serving the built files is not built yet; it is in the plan (section 9). The server details (host, TLS, how the binary is started and where its environment lives) were asked of @XOO-Daniel for Wed 2026-10-14 and have not arrived as of 2026-11-03, so this is the plan, not a tested setup. Migrations must be able to run against a PostgreSQL that is not in Docker: PR #24 (open) gives `db/migrate.sh` a `MIGRATOR_DATABASE_URL` for that; on `main` it still runs through the compose container.

### C.4 Data model detail and two stated choices

Soft delete keeps the row and its email: with PR #42 (migration 0004) the unique index covers every row, so nobody else can take a deleted member's email and restoring always works; a permanent delete frees it. Before PR #42 the email could be reused and the restore then failed with 409 (issue #41). Every query that reads users ignores deleted rows. The role is a column, not a roles table: two fixed roles, one per user, so a join table adds complexity without a new capability. Passwords are stored only as bcrypt hashes and never logged. Sessions are opaque server-side IDs, not JWTs, so sign out and role changes take effect immediately. The app connects with a least-privilege database role (rows only); migrations run with a separate role. **Two stated choices.** Session IDs are stored as they are, not hashed: if the database leaked, every session that has not expired could be used at once. Storing a hash of the ID, with the plain value only in the cookie, would close that; I left it out because it adds code to every session lookup and this database is not exposed beyond the app, and I am recording it so it is a decision and not an oversight. Expired sessions are refused by the lookup (R2), so their rows are harmless, but nothing deletes them: `DeleteExpiredSessions` exists in the data layer and no code calls it yet, so the table grows slowly. Accepted for this exercise; the fix is one call to it when someone signs in.

### C.5 Safeguards, in full

- **Passwords:** bcrypt hashes; the login error is generic so it does not reveal whether an email exists; `password_hash` is never in any response.
- **Session:** random ID from `crypto/rand`; cookie is `HttpOnly`, `SameSite=Lax` and `Secure` over HTTPS; server-side expiry (R2); deleted on sign out. "Over HTTPS" means the request arrived over TLS or through a proxy that sets `X-Forwarded-Proto: https`; on plain `http://localhost` the flag is off, because Safari refuses to keep a `Secure` cookie there and nobody can read traffic that never leaves the machine. Sign out ends only the session it came in on, so a second browser stays signed in.
- **Sign in request:** `POST /api/login` accepts `application/json` only (415 otherwise), so a form on another site cannot post a sign in; the body is limited to 4 KB and unknown fields are a 400. Every failure (wrong password, unknown email, deleted member, unusable input) does one bcrypt check and returns the same 401, so the answer and its timing do not reveal which emails have an account.
- **CSRF:** every state-changing request must carry an `X-CSRF-Token` header that matches the session's token (returned by `GET /api/me`, kept in memory by the SPA).
- **Input validation (service):** email format and length, display name trimmed and 1 to 100 characters, role must be `member` or `admin`; the JSON decoder rejects unknown fields.
- **Injection and XSS:** parameterized SQL only; React escaping, no `dangerouslySetInnerHTML`; a CSP header.
- **Headers and errors:** security headers set in Go middleware; `Cache-Control: no-store` on authenticated responses; no secrets in URLs; generic error bodies, details only in the server log.
- **Server-side role check:** section 6.

### C.6 Tests mapped to use cases

Four levels: Go service tests (a table of role by action for the policy), Go API tests (`httptest` against a test PostgreSQL database), frontend tests (Vitest and React Testing Library), and end-to-end tests (Playwright) that follow the use cases, including the refused ones. Test names are the real ones on `main` (checked 2026-11-03); one name per row, each feature has more. Security tests (abuse cases S1 to S18) and URL tests (U1 to U11) are in Appendix A; both trace back to these use cases.

| Use case | What the test proves | Level | Intended test |
| --- | --- | --- | --- |
| UC1 | Correct credentials create a session; wrong password and unknown email give the same error | service, API, e2e | `TestLogin_Success`, `TestLogin_WrongPasswordAndUnknownEmailAreIdentical` |
| UC2 | Sign out deletes the session; the old cookie then gets 401 | API, e2e | `TestLogout_EndsTheSessionOnTheServer` |
| UC3 | A signed-in user sees their own profile; anonymous gets 401 and the app shows login | API, component, e2e | `TestMe_BadCookiesAreTheSameGeneric401` |
| UC4 | Admin gets the list; Member gets 403; anonymous and expired sessions get 401 | service, API, e2e | `TestMemberList_MemberGets403WithNoData` |
| UC5 | Admin edit persists; Member request gets 403 and the database is unchanged; invalid, duplicate and missing-CSRF requests are rejected | service, API, e2e | `TestEditMember_MemberForbiddenNoChange` |
| UC6 | Admin changes another user's role; self-demotion is refused and the Admin stays Admin | service, API, e2e | `TestChangeRole_SelfDemotionRefused` |
| UC7 (stretch) | Admin soft-deletes a member: the row stays, sessions end in the same transaction, the old cookie gets 401; a Member gets 403; self-delete (R5) is refused | store, service, API, e2e | `TestSoftDelete_AdminCannotDeleteSelf`, `TestSoftDelete_RevokesSessionsInOneTransaction` |
| UC8 (stretch) | Admin restores a deleted member, who can sign in again; the member's email stays taken while they are deleted (PR #42); a member who is not deleted gives 404 | store, API, e2e | `TestRestore_AdminRestoresMember`, `TestRestore_EmailTakenIs409` (renamed `TestRestore_DeletedMembersEmailStaysTaken` in PR #42) |
| UC9 (stretch) | Admin permanently deletes a soft-deleted member: the row and sessions are gone, `deleted_by` references are cleared; an active member gives 404 and stays; a Member gets 403 | store, service, API, e2e | `TestPermanentDelete_RemovesRowAndSessions`, `TestPermanentDelete_ActiveMemberIsNotFound` |
| UC10 (stretch) | Admin adds a member who can then sign in; a Member gets 403; a bad CSRF token 403; every validation rule is a 400 on its field; a malformed or padded email is 400 and an email from any domain is accepted; a duplicate email is 409; unknown fields are 400; SQL and HTML in the name are stored as data | service, API, web, e2e | `TestCreateMember_AdminAddsAMember`, `TestCreateMember_Validation`, `TestCreateMember_DuplicateEmail` and the Add user modal tests |
| R3 | The database refuses an empty or padded email and a blank display name, stores an email from any domain, and (PR #42) refuses a deleted member's email for anyone else | store | `TestUsers_EmailMustBeCleanAndNotEmpty`, `TestUsers_DisplayNameMustNotBeBlank`, `TestUsers_EmailMayBeInAnyDomain`, `TestUsers_EmailUniqueIncludingDeleted` (PR #42; replaces `TestUsers_EmailUniqueAmongActiveOnly`) |

### C.7 What happened against the first delivery plan

**What happened against the first plan (kept short).** The memo was not merged before the code, and the code was built by layer (screens first on a mock API, the real backend later) and not as vertical slices. On 2026-10-12 at 13:40 several PRs were merged together before each had been reviewed; that merge was reverted in #27 (approved by @XOO-Markrey) and the branches were replayed as new PRs. Whether that change of approach was a good one is a question for the Day-3 check, not something to hide.

### C.8 Endpoints and the single-member choice

Endpoints: `POST /api/login` (UC1), `POST /api/logout` (UC2), `GET /api/me` (UC3), `GET /api/members` (UC4), `PATCH /api/members/{id}` (UC5, UC6), `DELETE /api/members/{id}` (UC7), `POST /api/members/{id}/restore` (UC8), `DELETE /api/members/{id}/permanent` (UC9, 204 with no body) and `POST /api/members` (UC10, 201 with the member, never the password or its hash); `GET /api/members?status=deleted` lists deleted members, Admin only. Shared types live in `internal/model`; `cmd/server` wires the layers and `cmd/seed` creates the seed accounts. There is no endpoint that returns a single member, and none is planned (a choice the review asked for): the edit screen opens over the member list and finds the member in the `GET /api/members` response, so "Not found" for an id that is not in the list is decided by the screen, and `PATCH` still answers 404 if the member was deleted meanwhile. The URLs the browser shows, and what happens when they change, are in Appendix A.
