package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/store"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/testutil"
	"golang.org/x/crypto/bcrypt"
)

// The use-case tests run against the TEST database with mock users and sessions that testutil
// creates and removes. They never touch the development database. The policy test needs no database.

type who struct {
	user    testutil.User
	session testutil.Session
	actor   Actor
}

type env struct {
	t   *testing.T
	f   *testutil.Fixture
	svc *Service
}

func newEnv(t *testing.T) *env {
	t.Helper()
	f := testutil.New(t)
	db, err := store.Open(context.Background(), f.URL())
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(db.Close)
	return &env{t: t, f: f, svc: New(db).WithPasswordCost(bcrypt.MinCost)}
}

// person creates a mock user with a live session and signs them in through Authenticate, the
// way the middleware does, so the Actor is what a real request would carry.
func (e *env) person(name string, role model.Role) who {
	e.t.Helper()
	u := e.f.User(e.t, name, role)
	s := e.f.Session(e.t, u.ID)
	a, err := e.svc.Authenticate(context.Background(), s.ID)
	if err != nil {
		e.t.Fatalf("Authenticate %s: %v", name, err)
	}
	return who{user: u, session: s, actor: a}
}

func ptr[T any](v T) *T { return &v }

func TestPolicy_RoleByAction(t *testing.T) {
	admin := Actor{Me: model.Me{ID: 1, Role: model.RoleAdmin}}
	member := Actor{Me: model.Me{ID: 2, Role: model.RoleMember}}
	anonymous := Actor{}
	actions := map[string]Action{
		"list members": ActionListMembers, "list deleted members": ActionListDeletedMembers, "edit member": ActionEditMember,
		"change role": ActionChangeRole, "delete member": ActionDeleteMember, "restore member": ActionRestoreMember,
		"permanently delete member": ActionPermanentDeleteMember, "add member": ActionCreateMember, "list attendance": ActionListAttendance,
	}
	// Every action the policy has needs a row above. A new action added to policy.go without one
	// fails here, which is the point: someone must decide who may do it.
	covered := map[Action]bool{}
	for _, action := range actions {
		covered[action] = true
	}

	anyone := map[string]Action{"check in": ActionCheckIn}
	for _, action := range anyone {
		covered[action] = true
	}
	for a := Action(0); a < actionCount; a++ {
		if !covered[a] {
			t.Errorf("action %d has no row in this table: add it, with who may and may not do it", a)
		}
	}
	for name, action := range actions {
		if !Can(admin, action) {
			t.Errorf("an Admin must be allowed to %s", name)
		}
		if Can(member, action) {
			t.Errorf("a Member must not be allowed to %s", name)
		}
		if Can(anonymous, action) {
			t.Errorf("an anonymous user must not be allowed to %s", name)
		}
	}
	if Can(admin, Action(999)) {
		t.Errorf("an action the policy does not know must be refused, even for an Admin")
	}
	// An Admin role without an id is still anonymous: the id is what proves a session.
	if Can(Actor{Me: model.Me{Role: model.RoleAdmin}}, ActionEditMember) {
		t.Errorf("an actor with no id must be refused")
	}
}

// Roles story, S1 at the service level: if the HTTP role gate were removed, the service itself
// would still refuse a Member and an anonymous user for every operation on members, and nothing
// would change. Each operation is called with the Actor a handler would pass.
func TestService_EveryOperationRefusesNonAdmins(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	member := e.person("Gate Member", model.RoleMember)
	target := e.f.User(t, "Gate Target", model.RoleMember)
	gone := e.f.User(t, "Gate Gone", model.RoleMember)
	admin := e.person("Gate Admin", model.RoleAdmin)
	if err := e.svc.DeleteMember(ctx, admin.actor, gone.ID); err != nil { // so there is a deleted member to restore or purge
		t.Fatalf("setup delete: %v", err)
	}
	beforeTarget, beforeGone := e.f.Row(t, target.ID), e.f.Row(t, gone.ID)

	operations := map[string]func(Actor) error{
		"list members": func(a Actor) error { _, err := e.svc.ListMembers(ctx, a, false); return err },
		"list deleted": func(a Actor) error { _, err := e.svc.ListMembers(ctx, a, true); return err },
		"update member": func(a Actor) error {
			_, err := e.svc.UpdateMember(ctx, a, target.ID, UpdateInput{DisplayName: ptr("Hacked")})
			return err
		},
		"change role": func(a Actor) error {
			_, err := e.svc.UpdateMember(ctx, a, target.ID, UpdateInput{Role: ptr(model.RoleAdmin)})
			return err
		},
		"delete member":  func(a Actor) error { return e.svc.DeleteMember(ctx, a, target.ID) },
		"restore member": func(a Actor) error { _, err := e.svc.RestoreMember(ctx, a, gone.ID); return err },
		"purge member":   func(a Actor) error { return e.svc.PermanentlyDeleteMember(ctx, a, gone.ID) },
	}
	for who, actor := range map[string]Actor{"a Member": member.actor, "an anonymous user": {}} {
		for name, op := range operations {
			if err := op(actor); !errors.Is(err, ErrForbidden) {
				t.Errorf("%s calling %q: %v, want ErrForbidden", who, name, err)
			}
		}
	}
	if !testutil.Same(e.f.Row(t, target.ID), beforeTarget) || !testutil.Same(e.f.Row(t, gone.ID), beforeGone) {
		t.Error("a refused operation changed a row")
	}
}

func TestService_Authenticate(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	admin := e.person("Auth Admin", model.RoleAdmin)
	expired := e.f.ExpiredSession(t, admin.user.ID)

	for name, id := range map[string]string{"empty": "", "unknown": "nope", "forged": admin.session.ID + "x", "expired": expired.ID, "oversized": strings.Repeat("a", 5000)} {
		if _, err := e.svc.Authenticate(ctx, id); !errors.Is(err, ErrUnauthenticated) {
			t.Errorf("%s session id: %v, want ErrUnauthenticated", name, err)
		}
	}
	later := e.svc.WithClock(func() time.Time { return time.Now().Add(9 * time.Hour) })
	if _, err := later.Authenticate(ctx, admin.session.ID); !errors.Is(err, ErrUnauthenticated) {
		t.Errorf("a session nine hours later (R2): %v, want ErrUnauthenticated", err)
	}
	if admin.actor.ID != admin.user.ID || admin.actor.Role != model.RoleAdmin || admin.actor.CSRFToken != admin.session.CSRF {
		t.Errorf("the actor does not match the session: %+v", admin.actor)
	}
}

func TestService_UpdateMember_RefusesNonAdmin(t *testing.T) {
	e := newEnv(t)
	member := e.person("Plain Member", model.RoleMember)
	other := e.f.User(t, "Other Target", model.RoleMember)
	before := e.f.Row(t, other.ID)

	for name, in := range map[string]UpdateInput{
		"name": {DisplayName: ptr("Hacked")}, "email": {Email: ptr("hacked@primemanpower.jp")}, "role": {Role: ptr(model.RoleAdmin)},
	} {
		if _, err := e.svc.UpdateMember(context.Background(), member.actor, other.ID, in); !errors.Is(err, ErrForbidden) {
			t.Errorf("a Member changing %s: %v, want ErrForbidden", name, err)
		}
	}
	if _, err := e.svc.UpdateMember(context.Background(), Actor{}, other.ID, UpdateInput{DisplayName: ptr("x")}); !errors.Is(err, ErrForbidden) {
		t.Errorf("an anonymous actor: %v, want ErrForbidden", err)
	}
	if after := e.f.Row(t, other.ID); !testutil.Same(after, before) {
		t.Errorf("the row changed although every request was refused:\nbefore %+v\nafter  %+v", before, after)
	}
	for _, deleted := range []bool{false, true} {
		if _, err := e.svc.ListMembers(context.Background(), member.actor, deleted); !errors.Is(err, ErrForbidden) {
			t.Errorf("a Member listing members (deleted=%v): %v, want ErrForbidden", deleted, err)
		}
	}
}

func TestChangeRole_AdminChangesAnotherMember(t *testing.T) {
	e := newEnv(t)
	admin := e.person("Role Admin", model.RoleAdmin)
	target := e.f.User(t, "Role Target", model.RoleMember)
	m, err := e.svc.UpdateMember(context.Background(), admin.actor, target.ID, UpdateInput{Role: ptr(model.RoleAdmin)})
	if err != nil || m.Role != model.RoleAdmin || e.f.Row(t, target.ID).Role != model.RoleAdmin {
		t.Fatalf("UpdateMember: %+v, %v", m, err)
	}
}

// R1: an Admin cannot change their own role, so at least one Admin always exists.
func TestChangeRole_SelfDemotionRefused(t *testing.T) {
	e := newEnv(t)
	admin := e.person("Self Admin", model.RoleAdmin)
	_, err := e.svc.UpdateMember(context.Background(), admin.actor, admin.user.ID, UpdateInput{Role: ptr(model.RoleMember)})
	if !errors.Is(err, ErrForbidden) {
		t.Fatalf("self-demotion: %v, want ErrForbidden", err)
	}
	if e.f.Row(t, admin.user.ID).Role != model.RoleAdmin {
		t.Errorf("the Admin must still be an Admin")
	}
	// The refusal covers the whole request: a name change sent together with it is not applied either.
	_, err = e.svc.UpdateMember(context.Background(), admin.actor, admin.user.ID, UpdateInput{DisplayName: ptr("Changed"), Role: ptr(model.RoleMember)})
	if !errors.Is(err, ErrForbidden) || e.f.Row(t, admin.user.ID).DisplayName != "Self Admin" {
		t.Errorf("a refused request must change nothing: %v", err)
	}
}

// Setting your own role to the value it already has is not a change, so it is accepted (the
// choice recorded in PR #13). The same request may carry other changes, which are applied.
func TestChangeRole_SameRoleForSelfIsNotAChange(t *testing.T) {
	e := newEnv(t)
	admin := e.person("Same Admin", model.RoleAdmin)
	m, err := e.svc.UpdateMember(context.Background(), admin.actor, admin.user.ID, UpdateInput{Role: ptr(model.RoleAdmin), DisplayName: ptr("Same Admin Renamed")})
	if err != nil || m.Role != model.RoleAdmin || m.DisplayName != "Same Admin Renamed" {
		t.Fatalf("same role for self: %+v, %v", m, err)
	}
	if _, err := e.svc.UpdateMember(context.Background(), admin.actor, admin.user.ID, UpdateInput{Role: ptr(model.RoleAdmin)}); err != nil {
		t.Errorf("a request that changes nothing: %v", err)
	}
}

// R4: the role is read from the database on every request, so a change applies from the next one.
func TestChangeRole_AppliesOnNextRequest(t *testing.T) {
	e := newEnv(t)
	a := e.person("Admin A", model.RoleAdmin)
	b := e.person("Admin B", model.RoleAdmin)
	if _, err := e.svc.UpdateMember(context.Background(), a.actor, b.user.ID, UpdateInput{Role: ptr(model.RoleMember)}); err != nil {
		t.Fatalf("demote B: %v", err)
	}
	again, err := e.svc.Authenticate(context.Background(), b.session.ID) // B's old session, unchanged
	if err != nil || again.Role != model.RoleMember {
		t.Fatalf("B's next request must see the new role: %+v, %v", again.Role, err)
	}
	if _, err := e.svc.ListMembers(context.Background(), again, false); !errors.Is(err, ErrForbidden) {
		t.Errorf("B, now a Member, listing members: %v, want ErrForbidden", err)
	}
}

// With two Admins, A demotes B, and then B (holding an Actor from before) cannot demote A:
// the role is re-read under the row lock, so one Admin always remains (R1, S9).
func TestChangeRole_AtLeastOneAdminRemains(t *testing.T) {
	e := newEnv(t)
	a := e.person("Remain A", model.RoleAdmin)
	b := e.person("Remain B", model.RoleAdmin)
	if _, err := e.svc.UpdateMember(context.Background(), a.actor, b.user.ID, UpdateInput{Role: ptr(model.RoleMember)}); err != nil {
		t.Fatalf("A demotes B: %v", err)
	}
	_, err := e.svc.UpdateMember(context.Background(), b.actor, a.user.ID, UpdateInput{Role: ptr(model.RoleMember)}) // b.actor still says admin
	if !errors.Is(err, ErrForbidden) {
		t.Fatalf("B demoting A: %v, want ErrForbidden", err)
	}
	if e.f.Row(t, a.user.ID).Role != model.RoleAdmin {
		t.Errorf("A must still be an Admin")
	}
}

// Two Admins demote each other at the same moment. Each request passes R1 on its own (the target
// is not the actor), so without the row locks both could succeed and nobody would be an Admin.
func TestChangeRole_MutualDemotionRace(t *testing.T) {
	e := newEnv(t)
	for i := 0; i < 20; i++ {
		x := e.person(fmt.Sprintf("Race X %d", i), model.RoleAdmin)
		y := e.person(fmt.Sprintf("Race Y %d", i), model.RoleAdmin)
		var wg sync.WaitGroup
		results := make(chan error, 2)
		for _, p := range [][2]who{{x, y}, {y, x}} {
			wg.Add(1)
			go func(actor, target who) {
				defer wg.Done()
				_, err := e.svc.UpdateMember(context.Background(), actor.actor, target.user.ID, UpdateInput{Role: ptr(model.RoleMember)})
				results <- err
			}(p[0], p[1])
		}
		wg.Wait()
		close(results)
		succeeded := 0
		for err := range results {
			if err == nil {
				succeeded++
			} else if !errors.Is(err, ErrForbidden) {
				t.Fatalf("round %d: unexpected error %v", i, err)
			}
		}
		admins := 0
		for _, u := range []testutil.User{x.user, y.user} {
			if e.f.Row(t, u.ID).Role == model.RoleAdmin {
				admins++
			}
		}
		if succeeded != 1 || admins != 1 {
			t.Fatalf("round %d: %d request(s) succeeded and %d Admin(s) remain; want exactly 1 and 1", i, succeeded, admins)
		}
	}
}

func TestEditMember_Validation(t *testing.T) {
	e := newEnv(t)
	admin := e.person("Valid Admin", model.RoleAdmin)
	target := e.f.User(t, "Valid Target", model.RoleMember)
	long := func(n int, s string) *string { return ptr(strings.Repeat(s, n)) }

	refused := []struct {
		name  string
		in    UpdateInput
		field string
	}{
		{"nothing to change", UpdateInput{}, ""},
		{"empty name", UpdateInput{DisplayName: ptr("")}, "displayName"},
		{"name of spaces only", UpdateInput{DisplayName: ptr("   ")}, "displayName"},
		{"101 characters", UpdateInput{DisplayName: long(101, "a")}, "displayName"},
		{"101 multi-byte characters", UpdateInput{DisplayName: long(101, "あ")}, "displayName"},
		{"email without @", UpdateInput{Email: ptr("not-an-email")}, "email"},
		{"email without a domain dot", UpdateInput{Email: ptr("a@b")}, "email"},
		{"email with a space", UpdateInput{Email: ptr("a b@example.com")}, "email"},
		{"email with two @", UpdateInput{Email: ptr("a@b@example.com")}, "email"},
		{"email over 254 characters", UpdateInput{Email: ptr(strings.Repeat("a", 250) + "@b.co")}, "email"},
		{"email local part over 64", UpdateInput{Email: ptr(strings.Repeat("a", 65) + "@example.com")}, "email"},
		{"email with spaces around it", UpdateInput{Email: ptr(" a@primemanpower.jp ")}, "email"},
		{"role owner", UpdateInput{Role: ptr(model.Role("owner"))}, "role"},
		{"empty role", UpdateInput{Role: ptr(model.Role(""))}, "role"},
		{"role in capitals", UpdateInput{Role: ptr(model.Role("Admin"))}, "role"},
	}
	before := e.f.Row(t, target.ID)
	for _, tc := range refused {
		_, err := e.svc.UpdateMember(context.Background(), admin.actor, target.ID, tc.in)
		var v *ValidationError
		if !errors.As(err, &v) || v.Field != tc.field {
			t.Errorf("%s: %v, want a ValidationError on %q", tc.name, err, tc.field)
		}
	}
	if after := e.f.Row(t, target.ID); !testutil.Same(after, before) {
		t.Errorf("a refused request changed the row")
	}

	for _, tc := range []struct {
		name string
		in   UpdateInput
	}{
		{"1 character", UpdateInput{DisplayName: ptr("A")}},
		{"100 characters", UpdateInput{DisplayName: long(100, "a")}},
		{"100 multi-byte characters", UpdateInput{DisplayName: long(100, "あ")}},
	} {
		if _, err := e.svc.UpdateMember(context.Background(), admin.actor, target.ID, tc.in); err != nil {
			t.Errorf("%s: %v", tc.name, err)
		}
	}
	mixed := "Mixed." + e.f.Email("Case Kept") // upper case in it, so "kept as typed" is visible
	m, err := e.svc.UpdateMember(context.Background(), admin.actor, target.ID, UpdateInput{DisplayName: ptr("  Padded Name  "), Email: &mixed})
	if err != nil || m.DisplayName != "Padded Name" || m.Email != mixed {
		t.Errorf("the name is trimmed and the email kept as typed: %+v, %v", m, err)
	}
}

// A request that fails any rule changes nothing, even when another part of it was valid.
// An email from any domain is valid (the primemanpower.jp-only rule was removed); only its
// shape is checked, so a well-formed address is never refused for the company it belongs to.
func TestValidate_EmailInAnyDomainIsAccepted(t *testing.T) {
	for _, email := range []string{
		"a@primemanpower.jp", "a@example.com", "a@gmail.com", "a@sub.primemanpower.jp",
		"a@evil-primemanpower.jp", "a@university.ac.jp", "First.Last+tag@Example.ORG",
	} {
		if _, err := validate(UpdateInput{Email: ptr(email)}); err != nil {
			t.Errorf("%s: %v, want it accepted", email, err)
		}
	}
}

func TestEditMember_AllOrNothing(t *testing.T) {
	e := newEnv(t)
	admin := e.person("All Admin", model.RoleAdmin)
	target := e.f.User(t, "All Target", model.RoleMember)
	taken := e.f.User(t, "Email Holder", model.RoleMember)
	before := e.f.Row(t, target.ID)

	_, err := e.svc.UpdateMember(context.Background(), admin.actor, target.ID, UpdateInput{DisplayName: ptr("New Name"), Email: ptr("bad email")})
	var v *ValidationError
	if !errors.As(err, &v) {
		t.Fatalf("a valid name with an invalid email: %v, want a ValidationError", err)
	}
	// This one passes validation and fails inside the database transaction, after the name was written.
	upperTaken := strings.ToUpper(taken.Email)
	_, err = e.svc.UpdateMember(context.Background(), admin.actor, target.ID, UpdateInput{DisplayName: ptr("New Name"), Role: ptr(model.RoleAdmin), Email: &upperTaken})
	if !errors.Is(err, ErrEmailTaken) {
		t.Fatalf("a taken email in another case: %v, want ErrEmailTaken", err)
	}
	if after := e.f.Row(t, target.ID); !testutil.Same(after, before) {
		t.Errorf("neither the name nor the role may change when the request fails:\nbefore %+v\nafter  %+v", before, after)
	}
	// The member's own email, as it is, is not a conflict.
	if _, err := e.svc.UpdateMember(context.Background(), admin.actor, target.ID, UpdateInput{Email: &target.Email}); err != nil {
		t.Errorf("a member keeping their own email: %v", err)
	}
}

func TestSoftDelete_AdminCannotDeleteSelf(t *testing.T) {
	e := newEnv(t)
	admin := e.person("Delete Self", model.RoleAdmin)
	if err := e.svc.DeleteMember(context.Background(), admin.actor, admin.user.ID); !errors.Is(err, ErrForbidden) {
		t.Fatalf("an Admin deleting themselves: %v, want ErrForbidden", err)
	}
	if e.f.Row(t, admin.user.ID).DeletedAt != nil {
		t.Errorf("the Admin must still be active (R5)")
	}
}

func TestSoftDelete_RevokesSessionsInOneTransaction(t *testing.T) {
	e := newEnv(t)
	admin := e.person("Revoker", model.RoleAdmin)
	victim := e.person("Revoked", model.RoleMember)
	second := e.f.Session(t, victim.user.ID)

	if err := e.svc.DeleteMember(context.Background(), admin.actor, victim.user.ID); err != nil {
		t.Fatalf("DeleteMember: %v", err)
	}
	row := e.f.Row(t, victim.user.ID)
	if !row.Exists || row.DeletedAt == nil || row.DeletedBy == nil || *row.DeletedBy != admin.user.ID {
		t.Errorf("the row must stay, marked as deleted by the Admin: %+v", row)
	}
	if n := e.f.SessionCount(t, victim.user.ID); n != 0 {
		t.Errorf("every session of the deleted member must end, %d remain", n)
	}
	for _, id := range []string{victim.session.ID, second.ID} {
		if _, err := e.svc.Authenticate(context.Background(), id); !errors.Is(err, ErrUnauthenticated) {
			t.Errorf("a deleted member's old session: %v, want ErrUnauthenticated", err)
		}
	}
}

func TestSoftDelete_RefusalsAndUnknownIDs(t *testing.T) {
	e := newEnv(t)
	admin := e.person("Del Admin", model.RoleAdmin)
	member := e.person("Del Member", model.RoleMember)
	target := e.f.User(t, "Del Target", model.RoleMember)
	before := e.f.Row(t, target.ID)

	if err := e.svc.DeleteMember(context.Background(), member.actor, target.ID); !errors.Is(err, ErrForbidden) {
		t.Errorf("a Member deleting: %v, want ErrForbidden", err)
	}
	if err := e.svc.DeleteMember(context.Background(), Actor{}, target.ID); !errors.Is(err, ErrForbidden) {
		t.Errorf("an anonymous actor deleting: %v, want ErrForbidden", err)
	}
	if !testutil.Same(e.f.Row(t, target.ID), before) {
		t.Errorf("a refused delete changed the row")
	}
	if err := e.svc.DeleteMember(context.Background(), admin.actor, 2_000_000_000); !errors.Is(err, ErrNotFound) {
		t.Errorf("an unknown id: %v, want ErrNotFound", err)
	}
	if err := e.svc.DeleteMember(context.Background(), admin.actor, target.ID); err != nil {
		t.Fatalf("DeleteMember: %v", err)
	}
	if err := e.svc.DeleteMember(context.Background(), admin.actor, target.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("deleting an already deleted member: %v, want ErrNotFound, not a silent success", err)
	}
	if _, err := e.svc.UpdateMember(context.Background(), admin.actor, target.ID, UpdateInput{DisplayName: ptr("x")}); !errors.Is(err, ErrNotFound) {
		t.Errorf("editing a deleted member: %v, want ErrNotFound", err)
	}
}

func TestRestore_AdminRestoresMember(t *testing.T) {
	e := newEnv(t)
	admin := e.person("Restore Admin", model.RoleAdmin)
	victim := e.f.User(t, "Restore Me", model.RoleMember)
	if err := e.svc.DeleteMember(context.Background(), admin.actor, victim.ID); err != nil {
		t.Fatalf("DeleteMember: %v", err)
	}
	m, err := e.svc.RestoreMember(context.Background(), admin.actor, victim.ID)
	if err != nil || m.DeletedAt != nil || m.ID != victim.ID {
		t.Fatalf("RestoreMember: %+v, %v", m, err)
	}
	row := e.f.Row(t, victim.ID)
	if row.DeletedAt != nil || row.DeletedBy != nil {
		t.Errorf("deleted_at and deleted_by must be cleared: %+v", row)
	}
	// The member is back in the list and can have a session again.
	members, err := e.svc.ListMembers(context.Background(), admin.actor, false)
	found := false
	for _, mm := range members {
		found = found || mm.ID == victim.ID
	}
	if err != nil || !found {
		t.Errorf("the restored member must be in the active list: %v", err)
	}
	s := e.f.Session(t, victim.ID)
	if _, err := e.svc.Authenticate(context.Background(), s.ID); err != nil {
		t.Errorf("a restored member's new session: %v", err)
	}
}

func TestRestore_Refusals(t *testing.T) {
	e := newEnv(t)
	admin := e.person("Refuse Admin", model.RoleAdmin)
	member := e.person("Refuse Member", model.RoleMember)
	victim := e.f.User(t, "Refuse Target", model.RoleMember)
	if err := e.svc.DeleteMember(context.Background(), admin.actor, victim.ID); err != nil {
		t.Fatalf("DeleteMember: %v", err)
	}

	if _, err := e.svc.RestoreMember(context.Background(), member.actor, victim.ID); !errors.Is(err, ErrForbidden) {
		t.Errorf("a Member restoring: %v, want ErrForbidden", err)
	}
	if _, err := e.svc.RestoreMember(context.Background(), Actor{}, victim.ID); !errors.Is(err, ErrForbidden) {
		t.Errorf("an anonymous actor restoring: %v, want ErrForbidden", err)
	}
	if e.f.Row(t, victim.ID).DeletedAt == nil {
		t.Errorf("a refused restore must leave the member deleted")
	}
	if _, err := e.svc.RestoreMember(context.Background(), admin.actor, 2_000_000_000); !errors.Is(err, ErrNotFound) {
		t.Errorf("an unknown id: %v, want ErrNotFound", err)
	}
	if _, err := e.svc.RestoreMember(context.Background(), admin.actor, member.user.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("restoring an active member: %v, want ErrNotFound", err)
	}
	// A new active member takes the deleted member's email: restoring is now a conflict (R3).
	if _, err := e.f.Pool().Exec(context.Background(), `INSERT INTO users (email, display_name, password_hash, role)
		VALUES (upper($1), 'Email Taker', $2, 'member')`, victim.Email, "$2b$12$"+strings.Repeat("a", 53)); err != nil {
		t.Fatalf("an active member reusing the deleted member's email: %v", err)
	}
	t.Cleanup(func() {
		_, _ = e.f.Pool().Exec(context.Background(), `DELETE FROM users WHERE display_name = 'Email Taker' AND lower(email) = lower($1)`, victim.Email)
	})
	if _, err := e.svc.RestoreMember(context.Background(), admin.actor, victim.ID); !errors.Is(err, ErrEmailTaken) {
		t.Errorf("restore with the email taken: %v, want ErrEmailTaken", err)
	}
	if e.f.Row(t, victim.ID).DeletedAt == nil {
		t.Errorf("a conflicting restore must leave the member deleted")
	}
}
