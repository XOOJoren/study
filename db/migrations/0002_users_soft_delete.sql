-- Soft delete for users (issue #12, design memo revision 3: UC7 delete, UC8 restore, rule R5).
--
-- A deleted member keeps their row: deleted_at says when, deleted_by says which Admin did it.
-- 0001 is not changed; this file only adds to it. No BEGIN/COMMIT here: db/migrate.sh wraps
-- each file in one transaction.

ALTER TABLE users
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN deleted_by bigint,
  ADD CONSTRAINT users_deleted_by_fkey FOREIGN KEY (deleted_by) REFERENCES users (id),
  -- deleted_by only makes sense for a deleted row.
  ADD CONSTRAINT users_deleted_by_requires_deleted_at CHECK (deleted_by IS NULL OR deleted_at IS NOT NULL);

-- Rule R3 (email unique, ignoring case) now applies to active members only, so a new member
-- can reuse the email of a deleted one. Restoring the deleted member then fails (409 in the
-- API) while the email is taken.
DROP INDEX users_email_lower_key;
CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email)) WHERE deleted_at IS NULL;

COMMENT ON COLUMN users.deleted_at IS 'When the member was soft-deleted; NULL for an active member. Every query that reads users must ignore rows where this is set.';
COMMENT ON COLUMN users.deleted_by IS 'The Admin who deleted the member (users.id); NULL unless deleted_at is set.';
COMMENT ON INDEX users_email_lower_key IS 'Email is unique ignoring case among active members only (rule R3).';
