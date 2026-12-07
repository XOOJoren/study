# backend

The Go API. Layers follow the design memo, section 5:

```
cmd/server        wires the layers and listens on PORT
cmd/seed          creates the first Admin and Member
internal/httpapi  JSON in and out, cookie to user, CSRF check, security headers, errors to status codes
internal/service  the use cases (UC1 to UC8), validation, the authorization policy
internal/store    SQL, and nothing else
internal/model    the types the layers share
internal/seed     what cmd/seed runs
internal/testutil mock users and sessions for the database tests (never imported by the server)
```

## Set up, sign in and sign out

From the repo root, with Docker running:

```sh
cd db && docker compose up -d            # PostgreSQL on 127.0.0.1:5433 (see db/compose.yaml)
db/migrate.sh                            # applies every migration to the development database
db/migrate.sh member_portal_test         # the same for the test database

cd backend
cp .env.example .env                     # then put the APP_DB_PASSWORD from db/.env into it
set -a && . ./.env && set +a             # load it into this shell
go run ./cmd/seed                        # creates the accounts below and prints their passwords once
go run ./cmd/server                      # listens on :8080
```

`go run ./cmd/seed` creates **aiko.tanaka@primemanpower.jp** (Admin) and **ben.reyes@primemanpower.jp** (Member).
It generates a random 20-character password for each and prints it once; only the bcrypt hash is
stored, and no password is in the repo. To choose the passwords instead, set `SEED_ADMIN_PASSWORD`
and `SEED_MEMBER_PASSWORD` (12 to 72 bytes) before running it. Running it again changes nothing: an
account that exists is never overwritten.

Try the API with curl (the sign-in must be JSON; a form post is refused with 415):

```sh
# Sign in: 200 and a session cookie saved to cookies.txt
curl -si -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"ben.reyes@primemanpower.jp","password":"<the printed password>"}' http://localhost:8080/api/login

# Who am I: 200 with the user and a csrfToken; without the cookie, 401
curl -s -b cookies.txt http://localhost:8080/api/me

# Sign out needs the csrfToken from /api/me: 204. Without it, 403 and you stay signed in.
curl -si -b cookies.txt -X POST -H 'X-CSRF-Token: <csrfToken>' http://localhost:8080/api/logout

# The old cookie is useless now: 401
curl -si -b cookies.txt http://localhost:8080/api/me
```

## Environment

| Variable | Used by | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | server, seed | PostgreSQL URL for the `member_app` role (rows only) |
| `TEST_DATABASE_URL` | tests | the separate test database; unset skips the database tests |
| `PORT` | server | port to listen on, default 8080 |
| `SEED_ADMIN_PASSWORD`, `SEED_MEMBER_PASSWORD` | seed | optional passwords, 12 to 72 bytes |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME` | seed | optional: make the Admin this person instead of the example account |

## Tests

```sh
cd backend
set -a && . ./.env && set +a
gofmt -l . && go vet ./... && go test -race -count=1 ./...
```

The database tests use only `TEST_DATABASE_URL` and the mock users they create (and remove).
They run bcrypt at its cheapest cost so they do not wait; the server uses cost 12.

## The session cookie

`session` is set at sign in with `HttpOnly` (scripts on the page cannot read it), `SameSite=Lax`
(the browser does not send it with a cross-site POST), `Path=/` and `Max-Age=32400` (9 hours,
rule R2). **`Secure` is set only when the request arrived over HTTPS**, directly or through a
proxy that sends `X-Forwarded-Proto: https`. On plain `http://localhost` it is left off: Safari
refuses to keep a `Secure` cookie there, so sign-in would silently fail, and the flag would
protect nothing because that traffic never leaves the machine. Any deployment served over
HTTPS gets the flag with no setting to change. The 9 hours are counted from sign-in and are
never extended by use.

## Sign-in rate limit (S14)

Only wrong passwords count. After 5 for one email, or 20 from one address, within 15 minutes of the first, `POST /api/login` answers `429` with a `Retry-After` header (seconds) and checks no password, even a right one, until the window ends. A successful sign in clears that email's count. Known and unknown emails are paused the same way, so the limit does not reveal which have an account. The address is the connection's own; `X-Forwarded-For` is not trusted, so behind a reverse proxy every user shares one address count until the proxy's real-address handling is added. The counts are in memory: a restart clears them.

## Add user

`POST /api/members` (Admin only, with the `X-CSRF-Token` header) takes JSON `{displayName, email, role, password}`, all four required, and answers `201` with the new member (never the password or its hash). The password is 12 to 72 bytes, the same rule as the seed command, and only its bcrypt hash is stored. `400` names the field that failed, `409` means an active member already has that email (compared ignoring case), `403` is a Member or a missing or wrong CSRF token. A deleted member's email can be used again. In the app it is the "Add user" button on the Members screen.
