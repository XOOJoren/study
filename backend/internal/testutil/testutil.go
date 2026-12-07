// Package testutil is shared by the database tests of the other packages. It creates mock
// users and sessions in the TEST database (TEST_DATABASE_URL, the member_portal_test
// database) and removes them when the test ends. It is never imported by the server, and it
// never touches the development database.
package testutil

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/jackc/pgx/v5/pgxpool"
)

// A bcrypt-shaped value: the database only checks the prefix, and no test signs in with it.
var fakeHash = "$2b$12$" + strings.Repeat("a", 53)

// Fixture owns the mock rows one test creates. Emails carry a per-test prefix, so tests in
// different packages can run at the same time against the same database without meeting.
type Fixture struct {
	url    string
	pool   *pgxpool.Pool
	prefix string
	userID []int64
}

// User is a mock user.
type User struct {
	ID          int64
	Email       string
	DisplayName string
	Role        model.Role
}

// Session is a mock session with its CSRF token.
type Session struct {
	ID   string
	CSRF string
}

// Row is everything about a user row that a test compares before and after a request.
type Row struct {
	Exists       bool
	Email        string
	DisplayName  string
	PasswordHash string
	Role         model.Role
	UpdatedAt    time.Time
	DeletedAt    *time.Time
	DeletedBy    *int64
}

// New connects to the test database, or skips the test when TEST_DATABASE_URL is not set.
func New(t *testing.T) *Fixture {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set; start db/compose.yaml to run the database tests")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatalf("connect to the test database: %v", err)
	}
	f := &Fixture{url: url, pool: pool, prefix: fmt.Sprintf("t%s-", randomToken(5))}
	t.Cleanup(func() { f.cleanup(t) })
	return f
}

// URL is the connection URL of the test database, for opening the store under test.
func (f *Fixture) URL() string { return f.url }

// Pool is a direct connection, for the statements a test makes outside the code under test.
func (f *Fixture) Pool() *pgxpool.Pool { return f.pool }

// Email returns the email a mock user called name gets, in lower case.
func (f *Fixture) Email(name string) string {
	return f.prefix + strings.ToLower(strings.ReplaceAll(name, " ", ".")) + "@primemanpower.jp"
}

// User inserts a mock user.
func (f *Fixture) User(t *testing.T, name string, role model.Role) User {
	t.Helper()
	u := User{Email: f.Email(name), DisplayName: name, Role: role}
	err := f.pool.QueryRow(context.Background(),
		`INSERT INTO users (email, display_name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id`,
		u.Email, u.DisplayName, fakeHash, string(role)).Scan(&u.ID)
	if err != nil {
		t.Fatalf("insert mock user %s: %v", name, err)
	}
	f.userID = append(f.userID, u.ID)
	return u
}

// UserWithHash inserts a mock user whose password hash is the given one (a real bcrypt hash, so
// the user can sign in), instead of the placeholder User uses.
func (f *Fixture) UserWithHash(t *testing.T, name string, role model.Role, hash string) User {
	t.Helper()
	u := User{Email: f.Email(name), DisplayName: name, Role: role}
	err := f.pool.QueryRow(context.Background(),
		`INSERT INTO users (email, display_name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id`,
		u.Email, u.DisplayName, hash, string(role)).Scan(&u.ID)
	if err != nil {
		t.Fatalf("insert mock user %s: %v", name, err)
	}
	f.userID = append(f.userID, u.ID)
	return u
}

// Session inserts a session for the user that is valid for nine hours.
func (f *Fixture) Session(t *testing.T, userID int64) Session {
	return f.sessionExpiring(t, userID, time.Now().Add(9*time.Hour))
}

// ExpiredSession inserts a session that ended an hour ago.
func (f *Fixture) ExpiredSession(t *testing.T, userID int64) Session {
	return f.sessionExpiring(t, userID, time.Now().Add(-time.Hour))
}

func (f *Fixture) sessionExpiring(t *testing.T, userID int64, expires time.Time) Session {
	t.Helper()
	s := Session{ID: randomToken(32), CSRF: randomToken(32)}
	_, err := f.pool.Exec(context.Background(),
		`INSERT INTO sessions (id, user_id, csrf_token, created_at, expires_at) VALUES ($1, $2, $3, now(), $4)`,
		s.ID, userID, s.CSRF, expires)
	if err != nil {
		t.Fatalf("insert mock session: %v", err)
	}
	return s
}

// Row reads the current state of a user row, deleted or not.
func (f *Fixture) Row(t *testing.T, id int64) Row {
	t.Helper()
	var r Row
	err := f.pool.QueryRow(context.Background(),
		`SELECT email, display_name, password_hash, role, updated_at, deleted_at, deleted_by FROM users WHERE id = $1`, id).
		Scan(&r.Email, &r.DisplayName, &r.PasswordHash, &r.Role, &r.UpdatedAt, &r.DeletedAt, &r.DeletedBy)
	if err != nil {
		return Row{} // Exists stays false
	}
	r.Exists = true
	return r
}

// Same reports whether two snapshots of a row are equal, comparing the values behind the
// pointers (a plain == would compare their addresses).
func Same(a, b Row) bool { return reflect.DeepEqual(a, b) }

// SessionCount is how many sessions the user has.
func (f *Fixture) SessionCount(t *testing.T, userID int64) int {
	t.Helper()
	var n int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM sessions WHERE user_id = $1`, userID).Scan(&n); err != nil {
		t.Fatalf("count sessions: %v", err)
	}
	return n
}

// SessionExists reports whether a session with this id is stored.
func (f *Fixture) SessionExists(t *testing.T, id string) bool {
	t.Helper()
	var n int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM sessions WHERE id = $1`, id).Scan(&n); err != nil {
		t.Fatalf("look up session: %v", err)
	}
	return n == 1
}

// SessionTimes returns when a stored session was created and when it ends.
func (f *Fixture) SessionTimes(t *testing.T, id string) (created, expires time.Time) {
	t.Helper()
	err := f.pool.QueryRow(context.Background(), `SELECT created_at, expires_at FROM sessions WHERE id = $1`, id).Scan(&created, &expires)
	if err != nil {
		t.Fatalf("read session times: %v", err)
	}
	return created, expires
}

// ForgetEmail removes, when the test ends, the user (and their sessions) that something other
// than the fixture created with this email, such as the seed command.
func (f *Fixture) ForgetEmail(t *testing.T, email string) {
	t.Cleanup(func() {
		ctx := context.Background()
		pool, err := pgxpool.New(ctx, f.url)
		if err != nil {
			t.Errorf("clean up %s: %v", email, err)
			return
		}
		defer pool.Close()
		for _, q := range []string{
			`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE lower(email) = lower($1))`,
			`DELETE FROM users WHERE lower(email) = lower($1)`,
		} {
			if _, err := pool.Exec(ctx, q, email); err != nil {
				t.Errorf("clean up %s: %v", email, err)
			}
		}
	})
}

// cleanup removes every row this fixture made, in an order the foreign keys allow.
func (f *Fixture) cleanup(t *testing.T) {
	ctx := context.Background()
	defer f.pool.Close()
	if len(f.userID) == 0 {
		return
	}
	for _, q := range []string{
		`DELETE FROM sessions WHERE user_id = ANY($1)`,
		`UPDATE users SET deleted_by = NULL WHERE id = ANY($1) OR deleted_by = ANY($1)`,
		`DELETE FROM users WHERE id = ANY($1)`,
	} {
		if _, err := f.pool.Exec(ctx, q, f.userID); err != nil {
			t.Errorf("clean up mock rows: %v", err)
			return
		}
	}
}

func randomToken(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}
