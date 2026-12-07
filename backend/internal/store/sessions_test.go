package store

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
)

// A bcrypt-shaped value: the database only checks the prefix.
var someHash = "$2b$12$" + strings.Repeat("b", 53)

// UC1: a session is stored with the id, the CSRF token and both times it was given, and
// SessionUser then finds the user and the session id.
func TestSessions_CreateThenLookUp(t *testing.T) {
	db, f := openFixture(t)
	ctx := context.Background()
	u := f.User(t, "Sign In Owner", model.RoleMember)
	now := time.Now().Truncate(time.Microsecond)
	s := model.Session{ID: "id-" + f.Email("a"), CSRFToken: "csrf-token", CreatedAt: now, ExpiresAt: now.Add(9 * time.Hour)}

	if err := db.CreateSession(ctx, s, u.ID); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	created, expires := f.SessionTimes(t, s.ID)
	if !created.Equal(s.CreatedAt) || !expires.Equal(s.ExpiresAt) {
		t.Errorf("stored times %v / %v, want %v / %v", created, expires, s.CreatedAt, s.ExpiresAt)
	}
	me, err := db.SessionUser(ctx, s.ID, now.Add(time.Minute))
	if err != nil {
		t.Fatalf("SessionUser: %v", err)
	}
	if me.ID != u.ID || me.SessionID != s.ID || me.CSRFToken != "csrf-token" {
		t.Errorf("SessionUser returned %+v", me)
	}
}

// UC2: DeleteSession ends exactly one session and is safe to repeat.
func TestSessions_DeleteEndsOnlyThatSession(t *testing.T) {
	db, f := openFixture(t)
	ctx := context.Background()
	u := f.User(t, "Two Browsers", model.RoleMember)
	one, two := f.Session(t, u.ID), f.Session(t, u.ID)

	if err := db.DeleteSession(ctx, one.ID); err != nil {
		t.Fatalf("DeleteSession: %v", err)
	}
	if f.SessionExists(t, one.ID) || !f.SessionExists(t, two.ID) {
		t.Error("DeleteSession must remove the given session and leave the user's other one")
	}
	if _, err := db.SessionUser(ctx, one.ID, time.Now()); !errors.Is(err, ErrNotFound) {
		t.Errorf("a deleted session: %v, want ErrNotFound", err)
	}
	if err := db.DeleteSession(ctx, one.ID); err != nil {
		t.Errorf("deleting twice: %v, want nil", err)
	}
	if err := db.DeleteSession(ctx, "never-existed"); err != nil {
		t.Errorf("deleting an unknown session: %v, want nil", err)
	}
}

func TestSessions_DeleteExpired(t *testing.T) {
	db, f := openFixture(t)
	ctx := context.Background()
	u := f.User(t, "Housekeeping", model.RoleMember)
	live, old := f.Session(t, u.ID), f.ExpiredSession(t, u.ID)

	if _, err := db.DeleteExpiredSessions(ctx, time.Now()); err != nil {
		t.Fatalf("DeleteExpiredSessions: %v", err)
	}
	if !f.SessionExists(t, live.ID) || f.SessionExists(t, old.ID) {
		t.Error("only the expired session should be removed")
	}
}

// The seed command relies on CreateUser: R3 (email unique ignoring case, among active users).
func TestCreateUser_EmailRules(t *testing.T) {
	db, f := openFixture(t)
	ctx := context.Background()
	email := f.Email("Seeded Person")

	id, created, err := db.CreateUser(ctx, email, "Seeded Person", someHash, model.RoleAdmin)
	if err != nil || !created || id == 0 {
		t.Fatalf("first CreateUser: id %d created %v err %v", id, created, err)
	}
	f.ForgetEmail(t, email)

	// The same email in another case is the same email: nothing is added, and it is not an error.
	id2, created2, err := db.CreateUser(ctx, strings.ToUpper(email), "Someone Else", someHash, model.RoleMember)
	if err != nil || created2 || id2 != 0 {
		t.Errorf("duplicate CreateUser: id %d created %v err %v, want 0 false nil", id2, created2, err)
	}
	got, err := db.ActiveUserByEmail(ctx, email)
	if err != nil || got.DisplayName != "Seeded Person" || got.Role != model.RoleAdmin {
		t.Errorf("the original row must be untouched: %+v, %v", got, err)
	}

	// A deleted member's email can be used again (R3 applies to active members only).
	softDelete(t, db, id, id)
	if _, created3, err := db.CreateUser(ctx, email, "New Owner", someHash, model.RoleMember); err != nil || !created3 {
		t.Errorf("CreateUser after the old one was deleted: created %v err %v", created3, err)
	}

	// The database refuses a password that is not a bcrypt hash.
	if _, _, err := db.CreateUser(ctx, f.Email("Plain"), "Plain", "hunter2hunter2", model.RoleMember); err == nil {
		t.Error("a plain-text password was accepted")
	}
}
