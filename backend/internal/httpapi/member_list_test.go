package httpapi

import (
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
)

// The Admin member list on the real server (UC4, S1, S2, S4). Each test goes through the real
// router, service and store, against the TEST database; nothing here uses the mock.

// UC4: an Admin gets the members, and each row has only what the screen needs. The password hash,
// session data and CSRF tokens are never in the reply, even though the same table holds them.
func TestMemberList_AdminGetsOnlyTheScreensFields(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("List Admin", model.RoleAdmin)
	member := e.person("List Member", model.RoleMember)

	rec := e.do("GET", "/api/members", "", &admin, "")
	status(t, rec, 200)
	rows := e.list(admin, "")
	for _, who := range []string{admin.user.Email, member.user.Email} {
		found := false
		for _, r := range rows {
			found = found || r["email"] == who
		}
		if !found {
			t.Errorf("the list does not contain %s", who)
		}
	}
	want := []string{"deletedAt", "displayName", "email", "id", "role", "updatedAt"}
	for _, r := range rows {
		var got []string
		for k := range r {
			got = append(got, k)
		}
		sort.Strings(got)
		if strings.Join(got, ",") != strings.Join(want, ",") {
			t.Fatalf("a row has the fields %v, want exactly %v", got, want)
		}
	}
	lower := strings.ToLower(rec.Body.String())
	for _, secret := range []string{"password", "hash", "csrf", "session", "$2a$", "$2b$", admin.session.ID, admin.session.CSRF} {
		if strings.Contains(lower, strings.ToLower(secret)) {
			t.Errorf("the member list contains %q", secret)
		}
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Error("the member list must not be cached (U11)")
	}
}

// S1: a Member calling the list directly gets 403 and the body holds no member data.
func TestMemberList_MemberGets403WithNoData(t *testing.T) {
	e := newAPIEnv(t)
	member := e.person("List Refused Member", model.RoleMember)
	other := e.person("List Other Admin", model.RoleAdmin)

	for _, query := range []string{"", "?status=deleted", "?status=active"} {
		rec := e.do("GET", "/api/members"+query, "", &member, "")
		status(t, rec, 403)
		refusedBody(t, rec)
		if strings.Contains(rec.Body.String(), other.user.Email) || strings.Contains(rec.Body.String(), member.user.Email) {
			t.Errorf("GET /api/members%s answered 403 but the body holds member data: %s", query, rec.Body.String())
		}
	}
}

// S2, S4: no cookie, a forged cookie and an expired session are 401 with no member data.
func TestMemberList_NotSignedInGets401WithNoData(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("List 401 Admin", model.RoleAdmin)
	expired := e.f.ExpiredSession(t, admin.user.ID)

	for name, as := range map[string]*who{
		"no cookie":          nil,
		"a forged cookie":    {session: asSession("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "")},
		"an expired session": {session: expired},
	} {
		rec := e.do("GET", "/api/members", "", as, "")
		if rec.Code != 401 {
			t.Errorf("%s: status %d, want 401", name, rec.Code)
		}
		if strings.Contains(rec.Body.String(), admin.user.Email) {
			t.Errorf("%s: the 401 body holds member data", name)
		}
	}
}

// Roles story, through the real endpoint: with the HTTP role gate removed (the route only checks
// that someone is signed in), the service still asks the policy and refuses a Member. This
// registers the same handler without `a.admin(...)` and calls it with a Member's real session.
func TestMemberList_ServiceRefusesAMemberWithoutTheHTTPGate(t *testing.T) {
	e := newAPIEnv(t)
	member := e.person("List NoGate Member", model.RoleMember)
	admin := e.person("List NoGate Admin", model.RoleAdmin)

	a := &api{app: e.svc, limits: newFailureLimiter(nil)}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/members", a.authenticated(a.listMembers)) // no a.admin gate

	call := func(as who) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", "/api/members", nil)
		r.AddCookie(&http.Cookie{Name: SessionCookie, Value: as.session.ID})
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, r)
		return rec
	}
	rec := call(member)
	status(t, rec, 403)
	refusedBody(t, rec)
	if strings.Contains(rec.Body.String(), admin.user.Email) {
		t.Error("the Member got member data although the HTTP gate was missing")
	}
	status(t, call(admin), 200) // and the same route still serves an Admin, so the 403 above is the policy's
}
