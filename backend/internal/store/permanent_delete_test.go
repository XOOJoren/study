package store

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/testutil"
)

func permanentDelete(db *DB, id int64) error {
	return db.InTx(context.Background(), func(tx *Tx) error { return tx.PermanentDelete(context.Background(), id) })
}

// UC9: a soft-deleted member's row and sessions are removed for good, and the email is free.
func TestPermanentDelete_RemovesRowAndSessions(t *testing.T) {
	db, f := openFixture(t)
	admin := f.User(t, "Pd Admin", model.RoleAdmin)
	gone := f.User(t, "Pd Gone", model.RoleMember)
	softDelete(t, db, gone.ID, admin.ID)
	f.Session(t, gone.ID) // a session left behind: it must go with the row

	if err := permanentDelete(db, gone.ID); err != nil {
		t.Fatalf("PermanentDelete: %v", err)
	}
	if f.Row(t, gone.ID).Exists {
		t.Error("the row is still there")
	}
	if n := f.SessionCount(t, gone.ID); n != 0 {
		t.Errorf("%d sessions are still there", n)
	}
	if !f.Row(t, admin.ID).Exists {
		t.Error("the Admin who deleted the member must be untouched")
	}
	deleted, err := db.ListMembers(ctx(), true)
	if err != nil || contains(deleted, gone.ID) {
		t.Errorf("the member is still in the deleted list: %v", err)
	}
	// The email can be used again, as an active member, without any conflict.
	_, err = f.Pool().Exec(ctx(), `INSERT INTO users (email, display_name, password_hash, role) VALUES ($1, 'Same Email Again', $2, 'member')`,
		gone.Email, "$2b$12$"+strings.Repeat("a", 53))
	if err != nil {
		t.Errorf("reusing the email: %v", err)
	}
	t.Cleanup(func() {
		_, _ = f.Pool().Exec(ctx(), `DELETE FROM users WHERE display_name = 'Same Email Again' AND email = $1`, gone.Email)
	})
}

// R6: an active member is never removed, and a refused call changes nothing.
func TestPermanentDelete_ActiveMemberIsNotFound(t *testing.T) {
	db, f := openFixture(t)
	active := f.User(t, "Pd Active", model.RoleMember)
	before := f.Row(t, active.ID)
	f.Session(t, active.ID)

	if err := permanentDelete(db, active.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("an active member: %v, want ErrNotFound", err)
	}
	if !testutil.Same(f.Row(t, active.ID), before) || f.SessionCount(t, active.ID) != 1 {
		t.Error("the active member or their session changed")
	}
	if err := permanentDelete(db, 2_000_000_000); !errors.Is(err, ErrNotFound) {
		t.Errorf("an unknown id: %v, want ErrNotFound", err)
	}
}

// Removing an Admin who had deleted other members: those members stay deleted, and only the
// name of who deleted them is cleared. And a refusal (an active Admin with deleted_by pointers)
// must not clear anything.
func TestPermanentDelete_ClearsDeletedByAndKeepsDeletedAt(t *testing.T) {
	db, f := openFixture(t)
	boss := f.User(t, "Pd Boss", model.RoleAdmin)
	gone := f.User(t, "Pd Former Admin", model.RoleAdmin)
	one := f.User(t, "Pd Victim One", model.RoleMember)
	two := f.User(t, "Pd Victim Two", model.RoleMember)
	softDelete(t, db, one.ID, gone.ID)
	softDelete(t, db, two.ID, gone.ID)

	// While the former Admin is active, trying to remove them clears nothing.
	if err := permanentDelete(db, gone.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("an active Admin: %v, want ErrNotFound", err)
	}
	if by := f.Row(t, one.ID).DeletedBy; by == nil || *by != gone.ID {
		t.Fatalf("a refused removal changed deleted_by: %v", by)
	}

	softDelete(t, db, gone.ID, boss.ID)
	if err := permanentDelete(db, gone.ID); err != nil {
		t.Fatalf("PermanentDelete: %v", err)
	}
	for _, v := range []testutil.User{one, two} {
		row := f.Row(t, v.ID)
		if !row.Exists || row.DeletedAt == nil || row.DeletedBy != nil {
			t.Errorf("%s: want a row that is still deleted with no deleted_by, got %+v", v.DisplayName, row)
		}
	}
}

func TestPermanentDelete_TwiceIsNotFound(t *testing.T) {
	db, f := openFixture(t)
	admin := f.User(t, "Pd Twice Admin", model.RoleAdmin)
	gone := f.User(t, "Pd Twice", model.RoleMember)
	softDelete(t, db, gone.ID, admin.ID)
	if err := permanentDelete(db, gone.ID); err != nil {
		t.Fatal(err)
	}
	if err := permanentDelete(db, gone.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("the second removal: %v, want ErrNotFound", err)
	}
}

func ctx() context.Context { return context.Background() }
