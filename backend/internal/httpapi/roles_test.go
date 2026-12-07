package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
)

// Roles story (UC3, R4, S1, S2, U11): the server decides what each role may do, through the real
// router, service and store, against the TEST database.

// R4, S1: the role is read from the database on every request. The role is changed directly in
// the database, with no sign in again and no service call, and the very next request with the
// same cookie sees it, in both directions.
func TestRole_ChangedInTheDatabaseAppliesOnTheNextRequest(t *testing.T) {
	e := newAPIEnv(t)
	person := e.person("Role Flip", model.RoleAdmin)

	status(t, e.do("GET", "/api/members", "", &person, ""), 200) // an Admin may list
	if got := object(t, e.do("GET", "/api/me", "", &person, ""))["role"]; got != "admin" {
		t.Fatalf("role before the change = %v, want admin", got)
	}

	setRole := func(role string) {
		t.Helper()
		if _, err := e.f.Pool().Exec(context.Background(), `UPDATE users SET role = $2 WHERE id = $1`, person.user.ID, role); err != nil {
			t.Fatalf("set role directly in the database: %v", err)
		}
	}

	setRole("member") // demoted behind the server's back; the cookie and CSRF token are unchanged
	rec := e.do("GET", "/api/members", "", &person, "")
	status(t, rec, 403)
	refusedBody(t, rec)
	if got := object(t, e.do("GET", "/api/me", "", &person, ""))["role"]; got != "member" {
		t.Errorf("GET /api/me after the demotion says role %v, want member", got)
	}

	setRole("admin") // and promoted again
	status(t, e.do("GET", "/api/members", "", &person, ""), 200)
}

// UC3 and memo URL rule 4: GET /api/me gives the signed-in user and nobody else, whatever id,
// parameter or path is added; an id never gives access to another user.
func TestMe_IgnoresAnyIdOrParameter(t *testing.T) {
	e := newAPIEnv(t)
	me := e.person("Me Member", model.RoleMember)
	other := e.person("Me Other Admin", model.RoleAdmin)

	for _, query := range []string{
		"?id=" + strconv.FormatInt(other.user.ID, 10),
		"?userId=" + strconv.FormatInt(other.user.ID, 10) + "&user_id=" + strconv.FormatInt(other.user.ID, 10),
		"?email=" + other.user.Email,
		"?role=admin",
		"?id=1&id=2",
		"?id=",
		"?id=%27%20OR%201%3D1--",
	} {
		rec := e.do("GET", "/api/me"+query, "", &me, "")
		status(t, rec, 200)
		got := object(t, rec)
		if got["id"] != float64(me.user.ID) || got["email"] != me.user.Email || got["role"] != "member" {
			t.Errorf("GET /api/me%s returned %v, want only the signed-in Member", query, got)
		}
		if strings.Contains(rec.Body.String(), other.user.Email) {
			t.Errorf("GET /api/me%s leaked another user's email", query)
		}
	}

	// A path with an id is not a route at all: it never returns a user, and it needs no session to say so.
	for _, path := range []string{"/api/me/" + strconv.FormatInt(other.user.ID, 10), "/api/me/", "/api/me/1"} {
		rec := e.do("GET", path, "", &me, "")
		if rec.Code != http.StatusNotFound && rec.Code != http.StatusMethodNotAllowed {
			t.Errorf("GET %s: status %d, want 404 or 405", path, rec.Code)
		}
		if strings.Contains(rec.Body.String(), other.user.Email) || strings.Contains(rec.Body.String(), me.user.Email) {
			t.Errorf("GET %s returned a user", path)
		}
	}
}

// U11: every reply from an authenticated route carries Cache-Control: no-store, whether it is a
// success, a 403 (a Member on an admin route), or a 401 (no session), so a shared computer's
// Back button cannot show another person's data.
func TestAuthenticatedRepliesAreNeverCached(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Cache Admin", model.RoleAdmin)
	member := e.person("Cache Member", model.RoleMember)
	target := e.f.User(t, "Cache Target", model.RoleMember)

	routes := []struct{ method, path, body string }{
		{"GET", "/api/me", ""},
		{"GET", "/api/members", ""},
		{"GET", "/api/members?status=deleted", ""},
		{"PATCH", e.memberPath(target, ""), `{"displayName":"Cached"}`},
		{"DELETE", e.memberPath(target, ""), ""},
		{"POST", e.memberPath(target, "/restore"), ""},
		{"DELETE", e.memberPath(target, "/permanent"), ""},
		{"POST", "/api/logout", ""},
	}
	callers := map[string]struct {
		who  *who
		csrf string
	}{
		"an Admin":     {&admin, admin.session.CSRF},
		"a Member":     {&member, member.session.CSRF},
		"no session":   {nil, ""},
		"a bad cookie": {&who{session: asSession("not-a-real-session-id-not-a-real-session-id", "")}, ""},
	}
	for name, c := range callers {
		for _, route := range routes {
			r := httptest.NewRequest(route.method, route.path, strings.NewReader(route.body))
			if c.who != nil {
				r.AddCookie(&http.Cookie{Name: SessionCookie, Value: c.who.session.ID})
			}
			if c.csrf != "" {
				r.Header.Set("X-CSRF-Token", c.csrf)
			}
			rec := httptest.NewRecorder()
			e.router.ServeHTTP(rec, r)
			if got := rec.Header().Get("Cache-Control"); got != "no-store" {
				t.Errorf("%s on %s %s (status %d): Cache-Control = %q, want no-store", name, route.method, route.path, rec.Code, got)
			}
		}
	}
}
