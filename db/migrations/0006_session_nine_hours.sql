-- Rule R2 is now 9 hours (the 09:00-18:00 workday including the break), not 8.
--
-- Only the column description changes: the length is set by the service (SessionLength) at
-- sign-in, and the database only stores the end time. Sessions already stored keep the end time
-- they were given.
--
-- A new file and not a change to 0001, for the reason given in 0003: db/migrate.sh never runs a
-- file twice. No BEGIN/COMMIT here: db/migrate.sh wraps each file in one transaction.

COMMENT ON COLUMN sessions.expires_at IS 'Absolute end of the session, 9 hours after sign-in. Checked by the service on every request.';
