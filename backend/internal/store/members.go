package store

import (
	"context"
	"errors"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Every statement below is parameterized, and every one that reads or changes a user
// ignores deleted rows (deleted_at IS NULL), except ListMembers(deleted) and Restore, which
// are the two that are meant to find them. One forgotten filter is how soft delete breaks,
// so TestStore_AllUserQueriesIgnoreDeleted calls every function here for a deleted user.

const memberColumns = `id, email, display_name, role, updated_at, deleted_at`

// querier is what both the pool and a transaction offer, so the same SQL runs in either.
type querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

func scanMember(row pgx.Row) (model.Member, error) {
	var m model.Member
	err := row.Scan(&m.ID, &m.Email, &m.DisplayName, &m.Role, &m.UpdatedAt, &m.DeletedAt)
	return m, err
}

func isNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

// notFoundOr turns "no rows" into ErrNotFound and a unique violation on the email index
// into ErrEmailTaken. Anything else is returned as it is, for the caller to log.
func notFoundOr(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "users_email_lower_key" {
		return ErrEmailTaken
	}
	return err
}

// SessionUser finds a live session and its user for the session cookie. A session that has
// expired, or whose user is deleted, is not found, so a deleted member is signed out on
// their very next request (R4, UC7). now is passed in so tests can control the clock.
func (db *DB) SessionUser(ctx context.Context, sessionID string, now time.Time) (model.Me, error) {
	var me model.Me
	err := db.pool.QueryRow(ctx, `
		SELECT u.id, u.email, u.display_name, u.role, u.created_at, s.csrf_token, s.expires_at, s.id
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.id = $1 AND s.expires_at > $2 AND u.deleted_at IS NULL`,
		sessionID, now).
		Scan(&me.ID, &me.Email, &me.DisplayName, &me.Role, &me.CreatedAt, &me.CSRFToken, &me.SessionExpiresAt, &me.SessionID)
	return me, notFoundOr(err)
}

// ActiveUserByEmail is the lookup the sign-in will use. The comparison ignores case (R3) and a
// deleted member is not found, so signing in as one fails like a wrong password.
func (db *DB) ActiveUserByEmail(ctx context.Context, email string) (model.UserWithHash, error) {
	var u model.UserWithHash
	err := db.pool.QueryRow(ctx, `
		SELECT `+memberColumns+`, password_hash
		FROM users
		WHERE lower(email) = lower($1) AND deleted_at IS NULL`, email).
		Scan(&u.ID, &u.Email, &u.DisplayName, &u.Role, &u.UpdatedAt, &u.DeletedAt, &u.PasswordHash)
	return u, notFoundOr(err)
}

// Member returns one active member.
func (db *DB) Member(ctx context.Context, id int64) (model.Member, error) {
	m, err := scanMember(db.pool.QueryRow(ctx, `SELECT `+memberColumns+` FROM users WHERE id = $1 AND deleted_at IS NULL`, id))
	return m, notFoundOr(err)
}

// ListMembers returns the active members, or with deleted set only the deleted ones.
func (db *DB) ListMembers(ctx context.Context, deleted bool) ([]model.Member, error) {
	where := `deleted_at IS NULL`
	if deleted {
		where = `deleted_at IS NOT NULL`
	}
	rows, err := db.pool.Query(ctx, `SELECT `+memberColumns+` FROM users WHERE `+where+` ORDER BY lower(display_name), id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	members := []model.Member{}
	for rows.Next() {
		m, err := scanMember(rows)
		if err != nil {
			return nil, err
		}
		members = append(members, m)
	}
	return members, rows.Err()
}

// Tx is the set of writes that run inside one transaction. The application layer decides
// what to call and in what order; this layer only runs the SQL.
type Tx struct{ tx pgx.Tx }

// InTx runs fn in one transaction: it commits if fn returns nil and rolls back otherwise,
// so a request that fails any rule changes nothing.
func (db *DB) InTx(ctx context.Context, fn func(tx *Tx) error) error {
	tx, err := db.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }() // a no-op after Commit
	if err := fn(&Tx{tx: tx}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// LockActive reads the given active users and locks their rows until the transaction ends,
// in id order so two transactions locking the same pair cannot deadlock. Users who are
// deleted or missing are simply absent from the result. Holding the lock is what makes
// "the actor is still an Admin" and "the target is still active" true when the write happens.
func (t *Tx) LockActive(ctx context.Context, ids ...int64) (map[int64]model.Member, error) {
	rows, err := t.tx.Query(ctx, `
		SELECT `+memberColumns+` FROM users
		WHERE id = ANY($1) AND deleted_at IS NULL
		ORDER BY id FOR UPDATE`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	found := map[int64]model.Member{}
	for rows.Next() {
		m, err := scanMember(rows)
		if err != nil {
			return nil, err
		}
		found[m.ID] = m
	}
	return found, rows.Err()
}

// UpdateDetails changes the display name and/or the email of an active member; a nil field
// is left as it is. updated_at is refreshed by the database trigger.
func (t *Tx) UpdateDetails(ctx context.Context, id int64, displayName, email *string) (model.Member, error) {
	m, err := scanMember(t.tx.QueryRow(ctx, `
		UPDATE users SET display_name = COALESCE($2, display_name), email = COALESCE($3, email)
		WHERE id = $1 AND deleted_at IS NULL
		RETURNING `+memberColumns, id, displayName, email))
	return m, notFoundOr(err)
}

// InsertMember adds an active member and returns them. An email already used by an active member
// (compared ignoring case, rule R3) is ErrEmailTaken and nothing is added. The password must
// already be a bcrypt hash: the database refuses anything else.
func (t *Tx) InsertMember(ctx context.Context, email, displayName, passwordHash string, role model.Role) (model.Member, error) {
	m, err := scanMember(t.tx.QueryRow(ctx, `
		INSERT INTO users (email, display_name, password_hash, role)
		VALUES ($1, $2, $3, $4)
		RETURNING `+memberColumns, email, displayName, passwordHash, string(role)))
	return m, notFoundOr(err)
}

// SetRole changes the role of an active member.
func (t *Tx) SetRole(ctx context.Context, id int64, role model.Role) (model.Member, error) {
	m, err := scanMember(t.tx.QueryRow(ctx, `
		UPDATE users SET role = $2 WHERE id = $1 AND deleted_at IS NULL
		RETURNING `+memberColumns, id, string(role)))
	return m, notFoundOr(err)
}

// SoftDelete marks an active member as deleted by the given Admin. The row stays; the email,
// the password hash and everything else are untouched.
func (t *Tx) SoftDelete(ctx context.Context, id, by int64) error {
	tag, err := t.tx.Exec(ctx, `
		UPDATE users SET deleted_at = now(), deleted_by = $2 WHERE id = $1 AND deleted_at IS NULL`, id, by)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteSessionsOf ends every session of a user.
func (t *Tx) DeleteSessionsOf(ctx context.Context, userID int64) error {
	_, err := t.tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1`, userID)
	return err
}

// PermanentDelete removes a member who is already soft-deleted, for good (UC9, rule R6). The row
// is locked and checked first, so an active member, or no member, is ErrNotFound and nothing
// changes. The member's sessions go with the row (ON DELETE CASCADE). Rows that name this
// member in deleted_by keep their deleted_at but lose the name, because the foreign key would
// otherwise refuse the delete; that record of who deleted them is the one thing lost.
func (t *Tx) PermanentDelete(ctx context.Context, id int64) error {
	var locked int64
	err := t.tx.QueryRow(ctx, `SELECT id FROM users WHERE id = $1 AND deleted_at IS NOT NULL FOR UPDATE`, id).Scan(&locked)
	if err != nil {
		return notFoundOr(err)
	}
	if _, err := t.tx.Exec(ctx, `UPDATE users SET deleted_by = NULL WHERE deleted_by = $1`, id); err != nil {
		return err
	}
	_, err = t.tx.Exec(ctx, `DELETE FROM users WHERE id = $1`, id)
	return err
}

// Restore brings a deleted member back. It is the one statement that looks for deleted rows.
// It fails with ErrEmailTaken if an active member now uses the email, and with ErrNotFound
// if the member does not exist or is not deleted.
func (t *Tx) Restore(ctx context.Context, id int64) (model.Member, error) {
	m, err := scanMember(t.tx.QueryRow(ctx, `
		UPDATE users SET deleted_at = NULL, deleted_by = NULL WHERE id = $1 AND deleted_at IS NOT NULL
		RETURNING `+memberColumns, id))
	return m, notFoundOr(err)
}
