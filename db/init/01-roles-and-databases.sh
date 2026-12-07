#!/bin/sh
# Runs once, the first time the container starts with an empty data volume.
#
# Creates the two roles from the design memo (section 4) and two databases:
#   member_migrator  owns the databases and runs migrations (CREATE, ALTER, DROP)
#   member_app       what the Go server connects as: reads and writes rows, nothing else
#   member_portal       development data
#   member_portal_test  used by the integration tests
#
# Passwords come from the container environment (db/.env) and are passed to psql
# as variables, so they are quoted by psql and never pasted into the SQL text.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v migrator_pw="$MIGRATOR_DB_PASSWORD" -v app_pw="$APP_DB_PASSWORD" <<'SQL'
CREATE ROLE member_migrator LOGIN PASSWORD :'migrator_pw';
CREATE ROLE member_app LOGIN PASSWORD :'app_pw';
CREATE DATABASE member_portal OWNER member_migrator;
CREATE DATABASE member_portal_test OWNER member_migrator;
-- PostgreSQL lets every role connect to the maintenance database by default.
REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
SQL

for db in member_portal member_portal_test; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" -v db="$db" <<'SQL'
-- Only the owner and member_app may connect.
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO member_app;

-- member_app may use the schema but never create objects in it.
-- (PostgreSQL 15+ already denies CREATE to PUBLIC; kept explicit on purpose.)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO member_app;

-- Every table and sequence the migrator creates later is readable and writable
-- by member_app, without a GRANT in each migration.
ALTER DEFAULT PRIVILEGES FOR ROLE member_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO member_app;
ALTER DEFAULT PRIVILEGES FOR ROLE member_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO member_app;
SQL
done
