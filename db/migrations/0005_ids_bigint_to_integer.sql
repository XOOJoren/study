-- Member ids are integer (int4) instead of bigint (int8).
--
-- Covers every bigint column: users.id, users.deleted_by and sessions.user_id. The foreign keys
-- users_deleted_by_fkey and sessions_user_id_fkey are rebuilt by PostgreSQL as part of the type
-- change. users.id is an identity column, so its sequence changes type with it and its maximum
-- becomes 2147483647.
--
-- A new file and not a change to 0001 and 0002, for the reason given in 0003: db/migrate.sh never
-- runs a file twice. No BEGIN/COMMIT here: db/migrate.sh wraps each file in one transaction.
-- If any id is above 2147483647 the type change fails with "integer out of range" and nothing
-- is changed.

ALTER TABLE users
  ALTER COLUMN id         TYPE integer,
  ALTER COLUMN deleted_by TYPE integer;

ALTER TABLE sessions
  ALTER COLUMN user_id TYPE integer;
