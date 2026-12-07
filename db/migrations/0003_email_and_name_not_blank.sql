-- Two more last-line-of-defence rules for users (review of the users and sessions tables).
--
-- Why a new file and not a change to 0001: the development database has already applied
-- 0001, and db/migrate.sh never runs a file twice, so an edit to 0001 would reach new
-- databases but not that one. A forward migration reaches both, and each one is checked
-- against the rows that are already there (this fails, and rolls back, if one breaks a rule).
--
-- The numbering has a gap on purpose: 0002 belongs to the soft-delete work (user management),
-- which is built on top of this table. Files run in file-name order, and nothing here depends
-- on 0002.

-- An email is never empty and never starts or ends with whitespace. Without this, " a@x.jp"
-- and "a@x.jp" are different values for the unique index on lower(email) (rule R3), so one
-- person could hold two accounts, and "" could be stored as a sign-in name. The name is
-- reported by constraint name, so the tests can tell it from the other rules.
ALTER TABLE users
  ADD CONSTRAINT users_email_clean CHECK (email <> '' AND email !~ '^\s|\s$');

-- There is deliberately no rule on the email's domain: an account may use any email address
-- (the first version of this file limited it to primemanpower.jp; the memo review removed
-- that). The shape of the address is checked by the service, not here.

-- A display name must contain something other than whitespace. users_display_name_length
-- counts the spaces in "   " as characters, so it let a blank name through. The service trims
-- and validates (memo section 7); this is for a bug, a script or a manual query that does not.
ALTER TABLE users
  ADD CONSTRAINT users_display_name_not_blank CHECK (display_name !~ '^\s*$');

COMMENT ON COLUMN users.email IS 'Sign-in name. Any email address, but no empty value or padding (users_email_clean), unique ignoring case (index users_email_lower_key).';
COMMENT ON COLUMN users.display_name IS 'Name shown in the app, 1 to 100 characters and not only whitespace (users_display_name_not_blank).';
