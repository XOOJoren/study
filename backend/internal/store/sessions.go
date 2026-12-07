package store

import (
	"context"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
)

// CreateSession stores a new session for a user. The id is what goes in the cookie; it comes
// from the application layer, which makes it from 32 random bytes.
func (db *DB) CreateSession(ctx context.Context, s model.Session, userID int64) error {
	_, err := db.pool.Exec(ctx, `
		INSERT INTO sessions (id, user_id, csrf_token, created_at, expires_at)
		VALUES ($1, $2, $3, $4, $5)`, s.ID, userID, s.CSRFToken, s.CreatedAt, s.ExpiresAt)
	return err
}

// DeleteSession ends one session. Ending a session that is already gone is not an error, so
// signing out twice is the same as signing out once.
func (db *DB) DeleteSession(ctx context.Context, id string) error {
	_, err := db.pool.Exec(ctx, `DELETE FROM sessions WHERE id = $1`, id)
	return err
}

// DeleteExpiredSessions removes sessions that ended before now. Nothing needs it to be correct
// (an expired session is refused by the lookup anyway); it only keeps the table small.
func (db *DB) DeleteExpiredSessions(ctx context.Context, now time.Time) (int64, error) {
	tag, err := db.pool.Exec(ctx, `DELETE FROM sessions WHERE expires_at <= $1`, now)
	return tag.RowsAffected(), err
}

// CreateUser adds an active user and reports whether it did. An email already used by an active
// user (compared ignoring case, rule R3) adds nothing and is not an error, so seeding twice is
// safe. The password must already be a bcrypt hash: the database refuses anything else.
func (db *DB) CreateUser(ctx context.Context, email, displayName, passwordHash string, role model.Role) (int64, bool, error) {
	var id int64
	err := db.pool.QueryRow(ctx, `
		INSERT INTO users (email, display_name, password_hash, role)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (lower(email)) WHERE deleted_at IS NULL DO NOTHING
		RETURNING id`, email, displayName, passwordHash, string(role)).Scan(&id)
	if err != nil {
		if isNoRows(err) {
			return 0, false, nil
		}
		return 0, false, err
	}
	return id, true, nil
}
