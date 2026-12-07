# Project setup

How to take a fresh clone of this repository to a running Member Portal and a green test run. The app has three parts: a React, TypeScript and Tailwind front end (`web/`), a Go API (`backend/`) and a PostgreSQL database in Docker (`db/`).

Written on 2026-10-09 and tried on macOS (Apple silicon). The Go and PostgreSQL versions are the ones decided for this project in the review of the design memo (question 1): Go 1.26 and PostgreSQL 18.6. This guide covers local development only (section 9).

When a change to the app changes how to set it up, run or test it, update this guide in the same PR, so it is never out of date for long.

## 1. What you need

| Tool | Version | Notes |
| --- | --- | --- |
| Go | 1.26 (1.26.8 used) | `go.mod` and `go.work` say `go 1.26.0`. Check with `go version`. |
| PostgreSQL | 18.6 | Runs in Docker as `postgres:18.6-alpine` (see `db/compose.yaml`); no local install needed. |
| Node.js and npm | **20.19 or newer** (25.9.0 and npm 11.12.1 used) | The lockfile's own requirement: Vite 8, ESLint 10 and jsdom 29 need `^20.19.0`, `^22.13.0` or `24` and later. On an older Node the build fails with confusing errors. The scaffold follow-up (PR #24) pins it with `engines` in `web/package.json` and a `web/.nvmrc`; until that merges, check with `node --version`. |
| Docker with Compose | Rancher Desktop, Docker server 29.5.3 | Docker must be running. PostgreSQL itself runs in a container, so nothing else is installed. |
| git | any recent | The repository is private; you need access to `XOO-IST/onboarding-exercise`. |

## 2. Repository layout

```
.
├── go.work                     lets the editor and `go` commands see backend/ from this folder
├── .vscode/                    editor settings and recommended extensions
├── db/                         PostgreSQL (Docker)
│   ├── compose.yaml            postgres:18.6-alpine on 127.0.0.1:5433
│   ├── .env.example            template for db/.env (git-ignored)
│   ├── init/01-roles-and-databases.sh   creates the roles and databases, first start only
│   ├── migrate.sh              applies db/migrations/*.sql once each, in order
│   └── migrations/             SQL migrations, named 0001_name.sql, 0002_...
├── backend/                    Go module github.com/XOO-IST/onboarding-exercise/backend
│   ├── cmd/server/             entry point: reads the environment, starts the API, shuts down cleanly
│   ├── internal/httpapi/       API layer: routes, JSON, status codes (no SQL, no business rules)
│   ├── internal/store/         data layer: all SQL and the connection pool (decides nothing)
│   └── .env.example            template for backend/.env (git-ignored)
└── web/                        React + TypeScript + Tailwind (Vite)
    └── src/                    one folder per kind of code; see web/src/README.md
```

The application layer (`internal/service`) and `internal/model` are added with the first feature that needs them. The design memo lists the paths without the `backend/` prefix; they live under `backend/`.

## 3. First-time setup

```bash
git clone https://github.com/XOO-IST/onboarding-exercise.git
cd onboarding-exercise

cp db/.env.example db/.env              # then set the three passwords (letters and digits only)
cp backend/.env.example backend/.env    # then put APP_DB_PASSWORD from db/.env into both URLs
(cd web && npm ci)
```

Both `.env` files are git-ignored. Never commit them.

| File | Variable | Meaning |
| --- | --- | --- |
| `db/.env` | `POSTGRES_PASSWORD` | the database superuser, only for administering the container |
| | `MIGRATOR_DB_PASSWORD` | the role `member_migrator`, which owns the databases and runs migrations |
| | `APP_DB_PASSWORD` | the role `member_app`, which the Go server uses |
| | `POSTGRES_PORT` | host port, default 5433, bound to 127.0.0.1 only |
| `backend/.env` | `DATABASE_URL` | the `member_app` role on `member_portal`; required, the server will not start without it |
| | `TEST_DATABASE_URL` | the `member_app` role on `member_portal_test`; without it the database tests are skipped |
| | `PORT` | the API's port, default 8080. **Keep it 8080 while you use `npm run dev`:** `web/vite.config.ts` always proxies `/api` to `127.0.0.1:8080`, so with another `PORT` the front end cannot reach the API and the health check in section 5 fails. |

## 4. The database

```bash
docker compose -f db/compose.yaml up -d      # start PostgreSQL; wait until it reports healthy
docker compose -f db/compose.yaml ps
db/migrate.sh && db/migrate.sh member_portal_test
docker compose -f db/compose.yaml stop       # stop it; the data is kept
```

On the first start the init script creates two roles and two databases:

| Name | What it is | Can |
| --- | --- | --- |
| `member_migrator` | owns both databases | run migrations (create, alter, drop) |
| `member_app` | what the Go server connects as | select, insert, update and delete rows on the tables the migrator creates; nothing else |
| `member_portal` | the development database | |
| `member_portal_test` | the database for the integration tests | |

Passwords come from `db/.env` and are passed to `psql` as variables, so they never appear in the SQL text. `migrate.sh` runs each file in its own transaction as `member_migrator` and records it in `schema_migrations`, which `member_app` cannot read. There are no migrations yet.

## 5. Run it

In one terminal, the API:

```bash
cd backend
go build -o bin/server ./cmd/server
set -a && . ./.env && set +a && ./bin/server        # listens on :8080
```

In another, the front end:

```bash
cd web
npm run dev                                         # http://localhost:5173
```

The dev server forwards `/api` to the Go server, so the browser talks to one origin and needs no CORS. Check both parts and the database at once:

```bash
curl http://localhost:5173/api/health               # {"status":"ok","database":"ok"}
```

`GET /api/health` is set-up plumbing, not a feature. With the database stopped it answers `503` with a generic body, and the real error goes only to the server log.

## 6. Tests and checks

Every block below starts from the **repository root** and ends back in it: each one runs in a subshell `( ... )`, so a `cd` inside it does not carry over to the next block. Run them in any order.

Back end. The database tests need the container running (section 4) and `backend/.env` loaded, which the first line does:

```bash
(cd backend && set -a && . ./.env && set +a && gofmt -l . && go vet ./... && go test -race -count=1 ./...)
# gofmt prints nothing when everything is formatted
```

The same tests without changing folder (this is why the root has a `go.work`):

```bash
(set -a && . ./backend/.env && set +a && go test -race -count=1 ./backend/...)
```

Front end:

```bash
(cd web && npx tsc -b && npm run lint && npm test && npm run build)
# `npm test` is `vitest run --passWithNoTests`: it passes while a branch has no tests yet
```

## 7. Editor setup

Open the repository root in VS Code. `.vscode/extensions.json` recommends Go, Tailwind CSS IntelliSense and ESLint. `go.work` makes the Go language server load `backend/` from the root; without it the server loads no packages and marks every Go file as outside the workspace. `.vscode/settings.json` hides the false "Unknown at rule" warning that Tailwind's `@theme` triggers in the editor's built-in CSS linter; the build is not affected.

## 8. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `password authentication failed for user "member_app"` although the passwords match | Another PostgreSQL is listening on 5432 (a native install on the author's Mac, listening on all interfaces). The container uses **5433** to avoid it. Check with `netstat -an -p tcp | grep 5432`; `lsof` may not show a server run by another user. |
| A password in `db/.env` was changed and sign-in still fails | The init script runs only when the data volume is empty, so existing roles keep the old password. Reset with `docker compose -f db/compose.yaml down -v`, which **deletes the data**. |
| Two clones of the repository on one machine | `compose.yaml` fixes the project name (`member-portal`), so both clones share one container and volume, and the same passwords must be in both `db/.env` files. A `down -v` in one deletes the data for both. To give a clone its own container and volume, set `COMPOSE_PROJECT_NAME` to a different value in that clone (for example `COMPOSE_PROJECT_NAME=mp-second docker compose -f db/compose.yaml up -d`, and the same value on every later `docker compose` command). If both run at the same time they also need different `POSTGRES_PORT` values, with the same port in that clone's `backend/.env` URLs, because a host port can only be bound once. |
| `go test ./...` at the repository root fails with "directory prefix . does not contain modules listed in go.work" | The root is not a Go module. Use `go test ./backend/...`, or run from `backend/`. |
| The server exits with `DATABASE_URL is not set` or `connect to database` | Create `backend/.env` and load it as in section 5, and check the container is healthy. |
| Every Go file is red in the editor | Open the repository root so `go.work` is used. |
| The page shows API or database errors | Start Docker, bring the database up, start the API, then reload. |

## 9. Known limits

- Tried only on macOS (Apple silicon); there is no CI.
- This guide is for local development only. The app will run on the Linux server (design memo, section 3), and there is no deployment section yet; the server details are still to come.
- The API listens on `:8080`, which is every network interface, not only localhost. Binding it to `127.0.0.1` for development is a small change that is not made yet, and the limit matters more on a server than on a laptop. The database port, by contrast, is bound to `127.0.0.1` only (section 3).
- `go run ./cmd/server` should be equivalent to the build and run in section 5, but was not tried.
