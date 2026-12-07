package store

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/testutil"
)

// These tests use mock users and sessions that testutil creates in the TEST database and
// removes afterwards. They never touch the development database.

// File members_test.go
func openFixture(t *testing.T) (*DB, *testutil.Fixture) {
	t.Helper()

	//creates a throw away database
	f := testutil.New(t)
	db, err := Open(context.Background(), f.URL())
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(db.Close) // closing the database connection and doesn't stack up
	return db, f
}

func softDelete(t *testing.T, db *DB, id, by int64) {
	t.Helper()
	err := db.InTx(context.Background(), func(tx *Tx) error { return tx.SoftDelete(context.Background(), id, by) })
	if err != nil {
		t.Fatalf("SoftDelete: %v", err)
	}
}

func contains(members []model.Member, id int64) bool {
	for _, m := range members {
		if m.ID == id {
			return true
		}
	}
	return false
}

// The guard against a forgotten filter, the most likely way soft delete breaks (memo section 4):
// every function that reads or changes a user must find nothing for a deleted one. Restore and
// the Deleted list are the two that are meant to find deleted rows, and they are checked here too.
func TestStore_AllUserQueriesIgnoreDeleted(t *testing.T) {
	db, f := openFixture(t)
	ctx := context.Background()
	admin := f.User(t, "Admin One", model.RoleAdmin)
	gone := f.User(t, "Gone Member", model.RoleMember)
	softDelete(t, db, gone.ID, admin.ID)
	session := f.Session(t, gone.ID) // a session row for a deleted user, as if one had been left behind

	if _, err := db.SessionUser(ctx, session.ID, time.Now()); !errors.Is(err, ErrNotFound) {
		t.Errorf("SessionUser for a deleted user: %v, want ErrNotFound", err)
	}
	if _, err := db.ActiveUserByEmail(ctx, gone.Email); !errors.Is(err, ErrNotFound) {
		t.Errorf("ActiveUserByEmail for a deleted user: %v, want ErrNotFound", err)
	}
	if _, err := db.Member(ctx, gone.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("Member for a deleted user: %v, want ErrNotFound", err)
	}
	active, err := db.ListMembers(ctx, false)
	if err != nil {
		t.Fatalf("ListMembers: %v", err)
	}
	if contains(active, gone.ID) || !contains(active, admin.ID) {
		t.Errorf("the active list must have the Admin and not the deleted member")
	}
	deleted, err := db.ListMembers(ctx, true)
	if err != nil {
		t.Fatalf("ListMembers(deleted): %v", err)
	}
	if !contains(deleted, gone.ID) || contains(deleted, admin.ID) {
		t.Errorf("the deleted list must have only the deleted member")
	}

	err = db.InTx(ctx, func(tx *Tx) error {
		locked, err := tx.LockActive(ctx, gone.ID, admin.ID)
		if err != nil {
			return err
		}
		if _, found := locked[gone.ID]; found || len(locked) != 1 {
			t.Errorf("LockActive returned %d rows; it must return only the active Admin", len(locked))
		}
		name, email := "Renamed", "renamed@primemanpower.jp"
		if _, err := tx.UpdateDetails(ctx, gone.ID, &name, &email); !errors.Is(err, ErrNotFound) {
			t.Errorf("UpdateDetails for a deleted user: %v, want ErrNotFound", err)
		}
		if _, err := tx.SetRole(ctx, gone.ID, model.RoleAdmin); !errors.Is(err, ErrNotFound) {
			t.Errorf("SetRole for a deleted user: %v, want ErrNotFound", err)
		}
		if err := tx.SoftDelete(ctx, gone.ID, admin.ID); !errors.Is(err, ErrNotFound) {
			t.Errorf("SoftDelete of an already deleted user: %v, want ErrNotFound", err)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("InTx: %v", err)
	}

	// Restore is the exception: it finds the deleted member, and after it every query sees them again.
	err = db.InTx(ctx, func(tx *Tx) error {
		m, err := tx.Restore(ctx, gone.ID)
		if err != nil {
			return err
		}
		if m.DeletedAt != nil {
			t.Errorf("a restored member still has deletedAt set")
		}
		return nil
	})
	if err != nil {
		t.Fatalf("Restore: %v", err)
	}
	if _, err := db.Member(ctx, gone.ID); err != nil {
		t.Errorf("Member after Restore: %v", err)
	}
	if _, err := db.SessionUser(ctx, session.ID, time.Now()); err != nil {
		t.Errorf("SessionUser after Restore: %v", err)
	}
}

func TestStore_SessionUser(t *testing.T) {
	db, f := openFixture(t)
	ctx := context.Background()
	u := f.User(t, "Session Owner", model.RoleAdmin)
	live, expired := f.Session(t, u.ID), f.ExpiredSession(t, u.ID)

	me, err := db.SessionUser(ctx, live.ID, time.Now())
	if err != nil {
		t.Fatalf("SessionUser: %v", err)
	}
	if me.ID != u.ID || me.Role != model.RoleAdmin || me.CSRFToken != live.CSRF || !me.SessionExpiresAt.After(time.Now()) {
		t.Errorf("SessionUser returned %+v", me)
	}
	if _, err := db.SessionUser(ctx, expired.ID, time.Now()); !errors.Is(err, ErrNotFound) {
		t.Errorf("an expired session: %v, want ErrNotFound", err)
	}
	if _, err := db.SessionUser(ctx, "no-such-session", time.Now()); !errors.Is(err, ErrNotFound) {
		t.Errorf("an unknown session: %v, want ErrNotFound", err)
	}
	// The clock is a parameter: the same live session is expired for a caller whose time is later.
	if _, err := db.SessionUser(ctx, live.ID, time.Now().Add(9*time.Hour)); !errors.Is(err, ErrNotFound) {
		t.Errorf("a session read nine hours later: %v, want ErrNotFound", err)
	}
}

// Soft delete keeps the row: only deleted_at and deleted_by (and the trigger's updated_at) change.
func TestSoftDelete_KeepsTheRow(t *testing.T) {
	db, f := openFixture(t)
	admin := f.User(t, "Admin Two", model.RoleAdmin)
	victim := f.User(t, "Victim", model.RoleMember)
	before := f.Row(t, victim.ID)

	softDelete(t, db, victim.ID, admin.ID)

	after := f.Row(t, victim.ID)
	if !after.Exists || after.DeletedAt == nil || after.DeletedBy == nil || *after.DeletedBy != admin.ID {
		t.Fatalf("the row must stay, with deleted_at and deleted_by set: %+v", after)
	}
	if after.Email != before.Email || after.PasswordHash != before.PasswordHash || after.DisplayName != before.DisplayName || after.Role != before.Role {
		t.Errorf("a soft delete must not change the email, hash, name or role:\nbefore %+v\nafter  %+v", before, after)
	}
}

// updated_at moves forward on every successful change (memo section 4).
func TestEditMember_UpdatedAtChanges(t *testing.T) {
	db, f := openFixture(t)
	ctx := context.Background()
	u := f.User(t, "Updated Person", model.RoleMember)
	before := f.Row(t, u.ID).UpdatedAt
	name := "Updated Person Renamed"
	err := db.InTx(ctx, func(tx *Tx) error { _, err := tx.UpdateDetails(ctx, u.ID, &name, nil); return err })
	if err != nil {
		t.Fatalf("UpdateDetails: %v", err)
	}
	afterName := f.Row(t, u.ID)
	if !afterName.UpdatedAt.After(before) || afterName.DisplayName != name {
		t.Errorf("updated_at did not move after a name change: before %v after %v", before, afterName.UpdatedAt)
	}
	err = db.InTx(ctx, func(tx *Tx) error { _, err := tx.SetRole(ctx, u.ID, model.RoleAdmin); return err })
	if err != nil {
		t.Fatalf("SetRole: %v", err)
	}
	if !f.Row(t, u.ID).UpdatedAt.After(afterName.UpdatedAt) {
		t.Errorf("updated_at did not move after a role change")
	}
}

// R3 among active members only: two active users cannot share an email in any letter case, an
// active user may reuse a deleted user's email, and restoring while it is taken is refused.
func TestUsers_EmailUniqueAmongActiveOnly(t *testing.T) {
	db, f := openFixture(t)
	ctx := context.Background()
	admin := f.User(t, "Admin Three", model.RoleAdmin)
	first := f.User(t, "Shared Name", model.RoleMember)
	other := f.User(t, "Other Person", model.RoleMember)

	// Two active members: moving "other" onto the first one's email, in another case, is refused.
	upper := strings.ToUpper(first.Email)
	err := db.InTx(ctx, func(tx *Tx) error { _, err := tx.UpdateDetails(ctx, other.ID, nil, &upper); return err })
	if !errors.Is(err, ErrEmailTaken) {
		t.Fatalf("a duplicate email in another letter case: %v, want ErrEmailTaken", err)
	}

	// Delete the first member: its email is free for an active member again.
	softDelete(t, db, first.ID, admin.ID)
	err = db.InTx(ctx, func(tx *Tx) error { _, err := tx.UpdateDetails(ctx, other.ID, nil, &first.Email); return err })
	if err != nil {
		t.Fatalf("an active member reusing a deleted member's email: %v", err)
	}
	// Restoring the first member now collides with the active holder of the email.
	err = db.InTx(ctx, func(tx *Tx) error { _, err := tx.Restore(ctx, first.ID); return err })
	if !errors.Is(err, ErrEmailTaken) {
		t.Fatalf("Restore with the email taken: %v, want ErrEmailTaken", err)
	}
	if f.Row(t, first.ID).DeletedAt == nil {
		t.Errorf("a refused restore must leave the member deleted")
	}
}

// deleted_by only makes sense for a deleted row (memo section 4, migration 0002).
func TestUsers_DeletedByRequiresDeletedAt(t *testing.T) {
	_, f := openFixture(t)
	ctx := context.Background()
	admin := f.User(t, "Admin Four", model.RoleAdmin)
	member := f.User(t, "Check Member", model.RoleMember)
	tx, err := f.Pool().Begin(ctx)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	_, err = tx.Exec(ctx, `UPDATE users SET deleted_by = $2 WHERE id = $1`, member.ID, admin.ID)
	if err == nil {
		t.Fatal("deleted_by without deleted_at must be refused")
	}
	wantPgError(t, err, "23514", "users_deleted_by_requires_deleted_at")
}

// Everything in a transaction happens or nothing does: the marking, and the end of the
// member's sessions, are one unit (UC7).
func TestInTx_RollsBackEverything(t *testing.T) {
	db, f := openFixture(t)
	ctx := context.Background()
	admin := f.User(t, "Admin Five", model.RoleAdmin)
	victim := f.User(t, "Rollback Member", model.RoleMember)
	f.Session(t, victim.ID)

	boom := errors.New("the second step fails")
	err := db.InTx(ctx, func(tx *Tx) error {
		if err := tx.SoftDelete(ctx, victim.ID, admin.ID); err != nil {
			return err
		}
		if err := tx.DeleteSessionsOf(ctx, victim.ID); err != nil {
			return err
		}
		return boom
	})
	if !errors.Is(err, boom) {
		t.Fatalf("InTx: %v, want the step's error", err)
	}
	if f.Row(t, victim.ID).DeletedAt != nil || f.SessionCount(t, victim.ID) != 1 {
		t.Errorf("a failed transaction must leave the member active and the session in place")
	}

	// And when every step succeeds, both happen together.
	err = db.InTx(ctx, func(tx *Tx) error {
		if err := tx.SoftDelete(ctx, victim.ID, admin.ID); err != nil {
			return err
		}
		return tx.DeleteSessionsOf(ctx, victim.ID)
	})
	if err != nil {
		t.Fatalf("InTx: %v", err)
	}
	if f.Row(t, victim.ID).DeletedAt == nil || f.SessionCount(t, victim.ID) != 0 {
		t.Errorf("a successful transaction must mark the member and end their sessions")
	}
}
