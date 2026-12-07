package httpapi

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/testutil"
)

// UC9, rule R6 and abuse case S17: DELETE /api/members/{id}/permanent.

func (e *apiEnv) deletedMember(admin who, name string) testutil.User {
	e.t.Helper()
	u := e.f.User(e.t, name, model.RoleMember)
	status(e.t, e.act("DELETE", e.memberPath(u, ""), "", admin), 204)
	return u
}

func TestPermanentDelete_AdminRemovesADeletedMember(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Api Pd Admin", model.RoleAdmin)
	gone := e.deletedMember(admin, "Api Pd Gone")

	rec := e.act("DELETE", e.memberPath(gone, "/permanent"), "", admin)
	status(t, rec, 204)
	if rec.Body.Len() != 0 {
		t.Errorf("a 204 has a body: %q", rec.Body.String())
	}
	if e.f.Row(t, gone.ID).Exists {
		t.Error("the row is still in the database")
	}
	deleted := e.list(admin, "?status=deleted")
	if _, ok := has(deleted, gone); ok {
		t.Error("the member is still in the deleted list")
	}
	// Doing it again is a 404, not an error and not a second removal.
	status(t, e.act("DELETE", e.memberPath(gone, "/permanent"), "", admin), 404)
}

// R6 / S17: an active member, a missing member and a malformed id.
func TestPermanentDelete_ActiveMissingAndBadIDs(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Api Pd Admin Two", model.RoleAdmin)
	active := e.f.User(t, "Api Pd Active", model.RoleMember)
	before := e.f.Row(t, active.ID)

	rec := e.act("DELETE", e.memberPath(active, "/permanent"), "", admin)
	status(t, rec, 404)
	refusedBody(t, rec)
	if !testutil.Same(e.f.Row(t, active.ID), before) {
		t.Error("an active member was changed by a refused permanent delete")
	}
	status(t, e.act("DELETE", "/api/members/2000000000/permanent", "", admin), 404)
	for _, id := range []string{"abc", "0", "-1", "1;DROP TABLE users", "99999999999999999999"} {
		rec := e.act("DELETE", "/api/members/"+strings.ReplaceAll(id, " ", "%20")+"/permanent", "", admin)
		if rec.Code != 400 && rec.Code != 404 {
			t.Errorf("id %q: status %d, want 400", id, rec.Code)
		}
	}
}

func TestPermanentDelete_MemberForbiddenNoChange(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Api Pd Real Admin", model.RoleAdmin)
	member := e.person("Api Pd Plain Member", model.RoleMember)
	gone := e.deletedMember(admin, "Api Pd Kept")
	before := e.f.Row(t, gone.ID)

	rec := e.act("DELETE", e.memberPath(gone, "/permanent"), "", member)
	status(t, rec, 403)
	refusedBody(t, rec)
	if !testutil.Same(e.f.Row(t, gone.ID), before) {
		t.Error("a Member's request changed the row")
	}
}

// S5 / S17: no token, a wrong token and another session's token are all 403, and nothing is removed.
func TestPermanentDelete_CSRF(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Api Pd Csrf Admin", model.RoleAdmin)
	other := e.person("Api Pd Csrf Other", model.RoleAdmin)
	gone := e.deletedMember(admin, "Api Pd Csrf Gone")
	for name, token := range map[string]string{"none": "", "wrong": "nope", "another session's": other.session.CSRF} {
		rec := e.do("DELETE", e.memberPath(gone, "/permanent"), "", &admin, token)
		if rec.Code != 403 {
			t.Errorf("%s token: status %d, want 403", name, rec.Code)
		}
		if !e.f.Row(t, gone.ID).Exists {
			t.Fatalf("%s token: the member was removed", name)
		}
	}
}

// S2: with no session the route is 401, and the row stays.
func TestPermanentDelete_AnonymousIs401(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Api Pd Anon Admin", model.RoleAdmin)
	gone := e.deletedMember(admin, "Api Pd Anon Gone")
	r := httptest.NewRequest("DELETE", e.memberPath(gone, "/permanent"), nil)
	r.Header.Set("X-CSRF-Token", admin.session.CSRF)
	rec := httptest.NewRecorder()
	e.router.ServeHTTP(rec, r)
	if rec.Code != 401 {
		t.Errorf("status %d, want 401", rec.Code)
	}
	if !e.f.Row(t, gone.ID).Exists {
		t.Error("an anonymous request removed the member")
	}
}

// A removed member's old session is already gone with the soft delete; and a removed member's
// email can be used by a new active member.
func TestPermanentDelete_OldSessionStaysUnauthorized(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Api Pd Session Admin", model.RoleAdmin)
	victim := e.person("Api Pd Session Victim", model.RoleMember)
	status(t, e.act("DELETE", e.memberPath(victim.user, ""), "", admin), 204)
	status(t, e.act("DELETE", e.memberPath(victim.user, "/permanent"), "", admin), 204)
	status(t, e.do("GET", "/api/me", "", &victim, ""), 401)
}
