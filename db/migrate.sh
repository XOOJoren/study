#!/bin/sh
# Applies db/migrations/*.sql in file-name order to one database, as member_migrator,
# each inside its own transaction, and records it in schema_migrations so it never
# runs twice.
#
# Usage:  db/migrate.sh [database]
#         database defaults to member_portal; the tests use member_portal_test.
#
# Name new files with a zero-padded number first, e.g. 0001_users_and_sessions.sql.
set -eu
cd "$(dirname "$0")"
DB="${1:-member_portal}"

# psql inside the container, over its local socket.
run_psql() {
  docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -q -U member_migrator -d "$DB" "$@"
}

run_psql <<'SQL'
SET client_min_messages = warning; -- hide "already exists, skipping" on later runs
CREATE TABLE IF NOT EXISTS schema_migrations (
  version    text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
-- Bookkeeping only: the app role has no business here.
REVOKE ALL ON schema_migrations FROM member_app;
SQL

for file in migrations/*.sql; do
  [ -e "$file" ] || continue # no migrations yet
  version=$(basename "$file")
  applied=$(echo "SELECT 1 FROM schema_migrations WHERE version = :'v';" | run_psql -tA -v v="$version")
  [ -n "$applied" ] && continue

  echo "applying $version to $DB"
  {
    echo "BEGIN;"
    cat "$file"
    echo "INSERT INTO schema_migrations (version) VALUES (:'v');"
    echo "COMMIT;"
  } | run_psql -v v="$version"
done

echo "$DB is up to date"
