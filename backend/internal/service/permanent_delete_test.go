package service

import (
	"context"
	"errors"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
)

// UC9 and rule R6.
func TestPermanentDelete_AdminRemovesADeletedMember(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	admin := e.person("Pd Admin", model.RoleAdmin)
	victim := e.f.User(t, "Pd Victim", model.RoleMember)
	if err := e.svc.DeleteMember(ctx, admin.actor, victim.ID); err != nil {
		t.Fatal(err)
	}

	if err := e.svc.PermanentlyDeleteMember(ctx, admin.actor, victim.ID); err != nil {
		t.Fatalf("PermanentlyDeleteMember: %v", err)
	}
	if e.f.Row(t, victim.ID).Exists {
		t.Error("the row is still there")
	}
	deleted, err := e.svc.ListMembers(ctx, admin.actor, true)
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range deleted {
		if m.ID == victim.ID {
			t.Error("the member is still in the deleted list")
		}
	}
	// It cannot be done twice, and the Admin is unaffected.
	if err := e.svc.PermanentlyDeleteMember(ctx, admin.actor, victim.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("the second time: %v, want ErrNotFound", err)
	}
	if !e.f.Row(t, admin.user.ID).Exists {
		t.Error("the Admin was removed")
	}
}

func TestPermanentDelete_Refusals(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	admin := e.person("Pd Refuse Admin", model.RoleAdmin)
	member := e.person("Pd Refuse Member", model.RoleMember)
	gone := e.f.User(t, "Pd Refuse Gone", model.RoleMember)
	if err := e.svc.DeleteMember(ctx, admin.actor, gone.ID); err != nil {
		t.Fatal(err)
	}
	active := e.f.User(t, "Pd Refuse Active", model.RoleMember)
	before := e.f.Row(t, active.ID)

	if err := e.svc.PermanentlyDeleteMember(ctx, member.actor, gone.ID); !errors.Is(err, ErrForbidden) {
		t.Errorf("a Member: %v, want ErrForbidden", err)
	}
	if err := e.svc.PermanentlyDeleteMember(ctx, Actor{}, gone.ID); !errors.Is(err, ErrForbidden) {
		t.Errorf("anonymous: %v, want ErrForbidden", err)
	}
	if !e.f.Row(t, gone.ID).Exists {
		t.Error("a refused call removed the member")
	}
	// R6: an active member must be soft-deleted first.
	if err := e.svc.PermanentlyDeleteMember(ctx, admin.actor, active.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("an active member: %v, want ErrNotFound", err)
	}
	if got := e.f.Row(t, active.ID); !got.Exists || got.DeletedAt != nil || got.Email != before.Email {
		t.Errorf("the active member changed: %+v", got)
	}
	if err := e.svc.PermanentlyDeleteMember(ctx, admin.actor, 2_000_000_000); !errors.Is(err, ErrNotFound) {
		t.Errorf("an unknown id: %v, want ErrNotFound", err)
	}
}

// R4: the actor's role is read under the lock, so an Admin who was demoted a moment ago can no
// longer do it, even though their Actor still says Admin.
func TestPermanentDelete_StaleAdminIsRefused(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	admin := e.person("Pd Stale Admin", model.RoleAdmin)
	other := e.person("Pd Other Admin", model.RoleAdmin)
	gone := e.f.User(t, "Pd Stale Gone", model.RoleMember)
	if err := e.svc.DeleteMember(ctx, other.actor, gone.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := e.f.Pool().Exec(ctx, `UPDATE users SET role = 'member' WHERE id = $1`, admin.user.ID); err != nil {
		t.Fatal(err)
	}
	if err := e.svc.PermanentlyDeleteMember(ctx, admin.actor, gone.ID); !errors.Is(err, ErrForbidden) {
		t.Errorf("a demoted Admin: %v, want ErrForbidden", err)
	}
	if !e.f.Row(t, gone.ID).Exists {
		t.Error("a demoted Admin removed a member")
	}
}

func TestPolicy_PermanentDeleteIsAdminOnly(t *testing.T) {
	if !Can(Actor{Me: model.Me{ID: 1, Role: model.RoleAdmin}}, ActionPermanentDeleteMember) {
		t.Error("an Admin must be allowed")
	}
	if Can(Actor{Me: model.Me{ID: 2, Role: model.RoleMember}}, ActionPermanentDeleteMember) || Can(Actor{}, ActionPermanentDeleteMember) {
		t.Error("a Member and an anonymous actor must be refused")
	}
}
