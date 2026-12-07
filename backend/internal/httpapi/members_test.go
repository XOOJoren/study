package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/service"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/store"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/testutil"
	"golang.org/x/crypto/bcrypt"
)

// These tests send real HTTP requests through the router, the service and the store to the TEST
// database, with mock users and sessions that testutil creates and removes. Nothing here touches
// the development database.

type who struct {
	user    testutil.User
	session testutil.Session
}

type apiEnv struct {
	t      *testing.T
	f      *testutil.Fixture
	svc    *service.Service
	db     *store.DB
	router http.Handler
}

func newAPIEnv(t *testing.T) *apiEnv {
	t.Helper()
	f := testutil.New(t)
	db, err := store.Open(context.Background(), f.URL())
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(db.Close)
	svc := service.New(db).WithPasswordCost(bcrypt.MinCost) // a cheap bcrypt cost, so the tests do not wait
	return &apiEnv{t: t, f: f, svc: svc, db: db, router: NewRouter(db, svc)}
}

func (e *apiEnv) person(name string, role model.Role) who {
	e.t.Helper()
	u := e.f.User(e.t, name, role)
	return who{user: u, session: e.f.Session(e.t, u.ID)}
}

// do sends one request. as is the signed-in person (nil for none); csrf is the token header ("" for none).
func (e *apiEnv) do(method, path, body string, as *who, csrf string) *httptest.ResponseRecorder {
	e.t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if as != nil {
		r.AddCookie(&http.Cookie{Name: SessionCookie, Value: as.session.ID})
	}
	if csrf != "" {
		r.Header.Set("X-CSRF-Token", csrf)
	}
	rec := httptest.NewRecorder()
	e.router.ServeHTTP(rec, r)
	return rec
}

// act is do with the person's own CSRF token, the way the browser sends it.
func (e *apiEnv) act(method, path, body string, as who) *httptest.ResponseRecorder {
	e.t.Helper()
	return e.do(method, path, body, &as, as.session.CSRF)
}

func (e *apiEnv) memberPath(u testutil.User, suffix string) string {
	return fmt.Sprintf("/api/members/%d%s", u.ID, suffix)
}

func status(t *testing.T, rec *httptest.ResponseRecorder, want int) {
	t.Helper()
	if rec.Code != want {
		t.Fatalf("status = %d, want %d; body: %s", rec.Code, want, rec.Body.String())
	}
}

func object(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &m); err != nil {
		t.Fatalf("body is not a JSON object: %v: %s", err, rec.Body.String())
	}
	return m
}

// refusedBody checks that an error reply has only a message (and maybe a field), and nothing
// that reveals SQL, a driver, a stack or a path (S13).
func refusedBody(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	m := object(t, rec)
	for key := range m {
		if key != "message" && key != "field" {
			t.Errorf("an error body must hold only message and field, it has %q", key)
		}
	}
	lower := strings.ToLower(rec.Body.String())
	for _, leak := range []string{"sql", "pgx", "pq:", "select ", "insert ", "panic", "goroutine", ".go:", "constraint", "users_"} {
		if strings.Contains(lower, leak) {
			t.Errorf("the error body leaks %q: %s", leak, rec.Body.String())
		}
	}
	return m
}

func (e *apiEnv) list(as who, query string) []map[string]any {
	e.t.Helper()
	rec := e.do("GET", "/api/members"+query, "", &as, "")
	status(e.t, rec, 200)
	var members []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &members); err != nil {
		e.t.Fatalf("the list is not a JSON array: %v", err)
	}
	return members
}

func has(members []map[string]any, u testutil.User) (map[string]any, bool) {
	for _, m := range members {
		if m["email"] == u.Email {
			return m, true
		}
	}
	return nil, false
}

func TestMe_ReturnsUserAndCSRF(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Me Admin", model.RoleAdmin)
	rec := e.do("GET", "/api/me", "", &admin, "")
	status(t, rec, 200)
	m := object(t, rec)
	for _, key := range []string{"id", "email", "displayName", "role", "createdAt", "csrfToken", "sessionExpiresAt"} {
		if _, ok := m[key]; !ok {
			t.Errorf("GET /api/me has no %q", key)
		}
	}
	if m["csrfToken"] != admin.session.CSRF || m["role"] != "admin" || m["email"] != admin.user.Email {
		t.Errorf("GET /api/me returned %v", m)
	}
	if strings.Contains(rec.Body.String(), "password") {
		t.Errorf("GET /api/me must never mention a password: %s", rec.Body.String())
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("an authenticated reply must not be cached, Cache-Control = %q", rec.Header().Get("Cache-Control"))
	}
}

// S2, S3, S4: every protected route answers 401 to no cookie, a random or modified cookie, an
// expired session and a deleted member's old session, and the reply carries no detail.
func TestRoutes_AnonymousUnauthorized(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Anon Admin", model.RoleAdmin)
	target := e.f.User(t, "Anon Target", model.RoleMember)
	expired := e.f.ExpiredSession(t, admin.user.ID)
	gone := e.person("Anon Gone", model.RoleMember)
	if rec := e.act("DELETE", e.memberPath(gone.user, ""), "", admin); rec.Code != 204 {
		t.Fatalf("delete setup: %d", rec.Code)
	}
	before := e.f.Row(t, target.ID)

	cookies := map[string]string{
		"no cookie": "", "random cookie": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
		"truncated cookie": admin.session.ID[:10], "modified cookie": admin.session.ID + "x",
		"expired session": expired.ID, "deleted member's old session": gone.session.ID,
	}
	routes := []struct{ method, path, body string }{
		{"GET", "/api/me", ""}, {"GET", "/api/members", ""}, {"GET", "/api/members?status=deleted", ""},
		{"PATCH", e.memberPath(target, ""), `{"displayName":"Hacked"}`},
		{"DELETE", e.memberPath(target, ""), ""}, {"POST", e.memberPath(target, "/restore"), ""},
		{"POST", "/api/logout", ""},
		{"DELETE", e.memberPath(target, "/permanent"), ""},
		{"POST", "/api/members", `{"displayName":"Intruder","email":"intruder@test.example","role":"admin","password":"intruder-password-1"}`},
	}
	for name, cookie := range cookies {
		for _, route := range routes {
			r := httptest.NewRequest(route.method, route.path, strings.NewReader(route.body))
			r.Header.Set("X-CSRF-Token", admin.session.CSRF) // even a correct token does not help without a session
			if cookie != "" {
				r.AddCookie(&http.Cookie{Name: SessionCookie, Value: cookie})
			}
			rec := httptest.NewRecorder()
			e.router.ServeHTTP(rec, r)
			if rec.Code != 401 {
				t.Errorf("%s on %s %s: status %d, want 401", name, route.method, route.path, rec.Code)
				continue
			}
			refusedBody(t, rec)
		}
	}
	if !testutil.Same(e.f.Row(t, target.ID), before) {
		t.Errorf("an anonymous request changed the row")
	}
}

func TestEditMember_MemberForbiddenNoChange(t *testing.T) {
	e := newAPIEnv(t)
	member := e.person("Plain Member", model.RoleMember)
	target := e.f.User(t, "Edit Target", model.RoleMember)
	before := e.f.Row(t, target.ID)
	for _, body := range []string{`{"displayName":"Hacked"}`, `{"email":"hacked@primemanpower.jp"}`, `{"role":"admin"}`} {
		rec := e.act("PATCH", e.memberPath(target, ""), body, member) // with the Member's own valid CSRF token
		status(t, rec, 403)
		refusedBody(t, rec)
	}
	if !testutil.Same(e.f.Row(t, target.ID), before) {
		t.Errorf("a Member's request changed the row")
	}
}

func TestChangeRole_MemberCannotPromoteSelf(t *testing.T) {
	e := newAPIEnv(t)
	member := e.person("Promote Me", model.RoleMember)
	status(t, e.act("PATCH", e.memberPath(member.user, ""), `{"role":"admin"}`, member), 403)
	if e.f.Row(t, member.user.ID).Role != model.RoleMember {
		t.Errorf("the Member must still be a Member")
	}
}

func TestChangeRole_AdminChangesAnotherMember(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Change Admin", model.RoleAdmin)
	target := e.f.User(t, "Change Target", model.RoleMember)
	rec := e.act("PATCH", e.memberPath(target, ""), `{"role":"admin"}`, admin)
	status(t, rec, 200)
	if m := object(t, rec); m["role"] != "admin" || m["id"] != float64(target.ID) || m["deletedAt"] != nil {
		t.Errorf("the reply must be the updated member: %v", m)
	}
	if e.f.Row(t, target.ID).Role != model.RoleAdmin {
		t.Errorf("the role was not saved")
	}
	if m, ok := has(e.list(admin, ""), target); !ok || m["role"] != "admin" {
		t.Errorf("the change must show in the list")
	}
}

func TestChangeRole_SelfDemotionRefused(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Demote Self", model.RoleAdmin)
	rec := e.act("PATCH", e.memberPath(admin.user, ""), `{"role":"member"}`, admin)
	status(t, rec, 403)
	refusedBody(t, rec)
	if e.f.Row(t, admin.user.ID).Role != model.RoleAdmin {
		t.Errorf("the Admin must still be an Admin")
	}
	// Sending the role they already have is not a change.
	status(t, e.act("PATCH", e.memberPath(admin.user, ""), `{"role":"admin","displayName":"Demote Self Renamed"}`, admin), 200)
}

// R4: after Admin A demotes Admin B, B's very next request with the old session is refused as a Member.
func TestChangeRole_AppliesOnNextRequest(t *testing.T) {
	e := newAPIEnv(t)
	a := e.person("Next A", model.RoleAdmin)
	b := e.person("Next B", model.RoleAdmin)
	status(t, e.do("GET", "/api/members", "", &b, ""), 200)
	status(t, e.act("PATCH", e.memberPath(b.user, ""), `{"role":"member"}`, a), 200)
	status(t, e.do("GET", "/api/members", "", &b, ""), 403)
	if m := object(t, e.do("GET", "/api/me", "", &b, "")); m["role"] != "member" {
		t.Errorf("/api/me must show the new role at once: %v", m["role"])
	}
}

func TestChangeRole_AtLeastOneAdminRemains(t *testing.T) {
	e := newAPIEnv(t)
	a := e.person("One A", model.RoleAdmin)
	b := e.person("One B", model.RoleAdmin)
	status(t, e.act("PATCH", e.memberPath(b.user, ""), `{"role":"member"}`, a), 200)
	status(t, e.act("PATCH", e.memberPath(a.user, ""), `{"role":"member"}`, b), 403)
	if e.f.Row(t, a.user.ID).Role != model.RoleAdmin {
		t.Errorf("one Admin must remain")
	}
}

// refused sends a PATCH and checks the status, the named field and that nothing changed.
func (e *apiEnv) refused(as who, target testutil.User, body string, want int, field string) {
	e.t.Helper()
	before := e.f.Row(e.t, target.ID)
	rec := e.act("PATCH", e.memberPath(target, ""), body, as)
	status(e.t, rec, want)
	if m := refusedBody(e.t, rec); field != "" && m["field"] != field {
		e.t.Errorf("body %s: field = %v, want %q", body, m["field"], field)
	}
	if !testutil.Same(e.f.Row(e.t, target.ID), before) {
		e.t.Errorf("body %s changed the row although it was refused", body)
	}
}

func TestEditMember_InvalidEmail(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Email Admin", model.RoleAdmin)
	target := e.f.User(t, "Email Target", model.RoleMember)
	for _, email := range []string{"", "plain", "a@b", "a b@example.com", "a@@example.com", " a@primemanpower.jp", strings.Repeat("a", 250) + "@b.co", strings.Repeat("a", 65) + "@example.com"} {
		body, _ := json.Marshal(map[string]string{"email": email})
		e.refused(admin, target, string(body), 400, "email")
	}
}

func TestEditMember_DisplayNameLength(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Name Admin", model.RoleAdmin)
	target := e.f.User(t, "Name Target", model.RoleMember)
	for _, name := range []string{"", "    ", strings.Repeat("a", 101), strings.Repeat("あ", 101)} {
		body, _ := json.Marshal(map[string]string{"displayName": name})
		e.refused(admin, target, string(body), 400, "displayName")
	}
	for _, name := range []string{"A", strings.Repeat("a", 100), strings.Repeat("あ", 100)} {
		body, _ := json.Marshal(map[string]string{"displayName": name})
		rec := e.act("PATCH", e.memberPath(target, ""), string(body), admin)
		status(t, rec, 200)
		if object(t, rec)["displayName"] != name {
			t.Errorf("a name of %d characters was not saved as sent", len([]rune(name)))
		}
	}
}

func TestEditMember_RoleValue(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Role Value Admin", model.RoleAdmin)
	target := e.f.User(t, "Role Value Target", model.RoleMember)
	for _, role := range []string{"owner", "", "Admin", "root"} {
		body, _ := json.Marshal(map[string]string{"role": role})
		e.refused(admin, target, string(body), 400, "role")
	}
}

func TestEditMember_DuplicateEmail(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Dup Admin", model.RoleAdmin)
	target := e.f.User(t, "Dup Target", model.RoleMember)
	holder := e.f.User(t, "Dup Holder", model.RoleMember)
	for _, email := range []string{holder.Email, strings.ToUpper(holder.Email)} {
		body, _ := json.Marshal(map[string]string{"email": email})
		e.refused(admin, target, string(body), 409, "email")
	}
	own, _ := json.Marshal(map[string]string{"email": target.Email})
	status(t, e.act("PATCH", e.memberPath(target, ""), string(own), admin), 200)
}

// S8: the strict decoder refuses fields a client must not set, and anything that is not one JSON object.
func TestEditMember_UnknownFieldsRefused(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Strict Admin", model.RoleAdmin)
	target := e.f.User(t, "Strict Target", model.RoleMember)
	for _, body := range []string{
		`{"displayName":"Ok","password_hash":"$2b$12$x"}`, `{"id":999}`, `{"created_at":"2020-01-01T00:00:00Z"}`,
		`{"deletedAt":null}`, `{"deleted_by":1}`, `{"displayName":"Ok","isAdmin":true}`,
		`{"displayName":5}`, `{"role":["admin"]}`, `not json`, ``, `{`, `{"displayName":"Ok"} {"displayName":"Two"}`,
		`{}`, `{"displayName":null}`, `[1]`, `"x"`, `{"displayName":"` + strings.Repeat("a", 70_000) + `"}`,
	} {
		e.refused(admin, target, body, 400, "")
	}
}

func TestEditMember_BadIDs(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Id Admin", model.RoleAdmin)
	for _, id := range []string{"abc", "0", "-1", "1.5", "99999999999999999999", url.PathEscape("1;DROP TABLE users"), url.PathEscape("1 OR 1=1")} {
		rec := e.act("PATCH", "/api/members/"+id, `{"displayName":"Ok"}`, admin)
		status(t, rec, 400)
		refusedBody(t, rec)
	}
	status(t, e.act("PATCH", "/api/members/2000000000", `{"displayName":"Ok"}`, admin), 404)
}

// S5: no token, a wrong token and a token from another session are all refused, and nothing changes.
func TestEditMember_CSRF(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Csrf Admin", model.RoleAdmin)
	other := e.person("Csrf Other Admin", model.RoleAdmin)
	target := e.f.User(t, "Csrf Target", model.RoleMember)
	before := e.f.Row(t, target.ID)
	for name, token := range map[string]string{"no token": "", "wrong token": "wrong", "another session's token": other.session.CSRF} {
		rec := e.do("PATCH", e.memberPath(target, ""), `{"displayName":"Hacked"}`, &admin, token)
		if rec.Code != 403 {
			t.Errorf("%s: status %d, want 403", name, rec.Code)
		}
		refusedBody(t, rec)
	}
	if !testutil.Same(e.f.Row(t, target.ID), before) {
		t.Errorf("a request without a valid CSRF token changed the row")
	}
	status(t, e.act("PATCH", e.memberPath(target, ""), `{"displayName":"Allowed"}`, admin), 200)
}

// S6: injection payloads are data. The tables are intact afterwards.
func TestEditMember_SQLInjectionIsData(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Inject Admin", model.RoleAdmin)
	target := e.f.User(t, "Inject Target", model.RoleMember)
	for _, name := range []string{"'; DROP TABLE users;--", "' OR '1'='1", `" OR ""="`} {
		body, _ := json.Marshal(map[string]string{"displayName": name})
		rec := e.act("PATCH", e.memberPath(target, ""), string(body), admin)
		status(t, rec, 200)
		if object(t, rec)["displayName"] != name {
			t.Errorf("%q must be stored as text", name)
		}
	}
	e.refused(admin, target, `{"email":"' OR '1'='1"}`, 400, "email")
	quoted := e.f.Email("o'brien") // an apostrophe in an email is data, not syntax
	body, _ := json.Marshal(map[string]string{"email": quoted})
	status(t, e.act("PATCH", e.memberPath(target, ""), string(body), admin), 200)
	if !e.f.Row(t, target.ID).Exists {
		t.Fatal("the users table must be intact")
	}
	if _, ok := has(e.list(admin, ""), admin.user); !ok {
		t.Errorf("the list must still work after the injection attempts")
	}
}

// S7: a name with HTML comes back unchanged as a JSON string; React shows it as text.
func TestEditMember_HTMLIsStoredAsText(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Html Admin", model.RoleAdmin)
	target := e.f.User(t, "Html Target", model.RoleMember)
	payload := `<img src=x onerror=alert(1)>`
	body, _ := json.Marshal(map[string]string{"displayName": payload})
	rec := e.act("PATCH", e.memberPath(target, ""), string(body), admin)
	status(t, rec, 200)
	if object(t, rec)["displayName"] != payload {
		t.Errorf("the name must come back unchanged: %s", rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/json" || rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("the reply must be JSON that a browser will not sniff as HTML: %q", ct)
	}
	if m, ok := has(e.list(admin, ""), target); !ok || m["displayName"] != payload {
		t.Errorf("the list must hold the name as sent")
	}
}

// S13: with the database unreachable the body is generic and carries no SQL or driver text.
func TestEditMember_DatabaseDownIsGeneric(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Down Admin", model.RoleAdmin)
	target := e.f.User(t, "Down Target", model.RoleMember)
	db, err := store.Open(context.Background(), e.f.URL())
	if err != nil {
		t.Fatal(err)
	}
	router := NewRouter(db, service.New(db))
	db.Close() // every query now fails, as it would with the database stopped

	for _, route := range []struct{ method, path, body string }{
		{"GET", "/api/me", ""}, {"GET", "/api/members", ""}, {"PATCH", e.memberPath(target, ""), `{"displayName":"x"}`},
	} {
		r := httptest.NewRequest(route.method, route.path, strings.NewReader(route.body))
		r.AddCookie(&http.Cookie{Name: SessionCookie, Value: admin.session.ID})
		r.Header.Set("X-CSRF-Token", admin.session.CSRF)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, r)
		if rec.Code != 500 {
			t.Errorf("%s %s: status %d, want 500", route.method, route.path, rec.Code)
		}
		m := refusedBody(t, rec)
		if m["message"] != "Something went wrong. Try again in a moment." {
			t.Errorf("%s %s: message %v is not the generic one", route.method, route.path, m["message"])
		}
	}
}

func TestSoftDelete_MemberForbiddenNoChange(t *testing.T) {
	e := newAPIEnv(t)
	member := e.person("Del Member", model.RoleMember)
	target := e.f.User(t, "Del Target", model.RoleMember)
	before := e.f.Row(t, target.ID)
	status(t, e.act("DELETE", e.memberPath(target, ""), "", member), 403)
	status(t, e.act("POST", e.memberPath(target, "/restore"), "", member), 403)
	if !testutil.Same(e.f.Row(t, target.ID), before) {
		t.Errorf("a Member's delete changed the row")
	}
}

func TestSoftDelete_CSRF(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Del Csrf Admin", model.RoleAdmin)
	other := e.person("Del Csrf Other", model.RoleAdmin)
	target := e.f.User(t, "Del Csrf Target", model.RoleMember)
	gone := e.f.User(t, "Del Csrf Gone", model.RoleMember)
	status(t, e.act("DELETE", e.memberPath(gone, ""), "", admin), 204) // so the restore route has something to restore
	for name, token := range map[string]string{"no token": "", "wrong token": "wrong", "another session's token": other.session.CSRF} {
		for _, route := range []struct{ method, path string }{
			{"DELETE", e.memberPath(target, "")}, {"POST", e.memberPath(gone, "/restore")},
		} {
			if rec := e.do(route.method, route.path, "", &admin, token); rec.Code != 403 {
				t.Errorf("%s on %s %s: status %d, want 403", name, route.method, route.path, rec.Code)
			}
		}
	}
	if e.f.Row(t, target.ID).DeletedAt != nil || e.f.Row(t, gone.ID).DeletedAt == nil {
		t.Errorf("a request without a valid CSRF token changed a row")
	}
}

// R5: an Admin cannot delete their own account.
func TestSoftDelete_AdminCannotDeleteSelf(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Self Delete Admin", model.RoleAdmin)
	rec := e.act("DELETE", e.memberPath(admin.user, ""), "", admin)
	status(t, rec, 403)
	refusedBody(t, rec)
	if e.f.Row(t, admin.user.ID).DeletedAt != nil {
		t.Errorf("the Admin must still be active")
	}
	status(t, e.do("GET", "/api/me", "", &admin, ""), 200)
}

func TestSoftDelete_BadAndUnknownIDs(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Del Id Admin", model.RoleAdmin)
	target := e.f.User(t, "Del Id Target", model.RoleMember)
	for _, id := range []string{"abc", "0", "-5"} {
		status(t, e.act("DELETE", "/api/members/"+id, "", admin), 400)
		status(t, e.act("POST", "/api/members/"+id+"/restore", "", admin), 400)
	}
	status(t, e.act("DELETE", "/api/members/2000000000", "", admin), 404)
	status(t, e.act("DELETE", e.memberPath(target, ""), "", admin), 204)
	status(t, e.act("DELETE", e.memberPath(target, ""), "", admin), 404) // already deleted: not a silent success
	status(t, e.act("PATCH", e.memberPath(target, ""), `{"displayName":"x"}`, admin), 404)
}

// R4, UC7: the deleted member's old cookie is refused on the very next request.
func TestSoftDelete_OldSessionIsRefusedNextRequest(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Old Admin", model.RoleAdmin)
	victim := e.person("Old Victim", model.RoleMember)
	status(t, e.do("GET", "/api/me", "", &victim, ""), 200)

	rec := e.act("DELETE", e.memberPath(victim.user, ""), "", admin)
	status(t, rec, 204)
	if rec.Body.Len() != 0 {
		t.Errorf("a 204 has no body, got %q", rec.Body.String())
	}
	status(t, e.do("GET", "/api/me", "", &victim, ""), 401)
	status(t, e.do("GET", "/api/members", "", &victim, ""), 401)
	row := e.f.Row(t, victim.user.ID)
	if !row.Exists || row.DeletedAt == nil || row.Email != victim.user.Email {
		t.Errorf("the row must stay: %+v", row)
	}
}

func TestMemberList_HidesDeletedByDefault(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("List Admin", model.RoleAdmin)
	kept := e.f.User(t, "List Kept", model.RoleMember)
	gone := e.f.User(t, "List Gone", model.RoleMember)
	status(t, e.act("DELETE", e.memberPath(gone, ""), "", admin), 204)

	active := e.list(admin, "")
	if _, ok := has(active, gone); ok {
		t.Errorf("the default list must not have the deleted member")
	}
	if m, ok := has(active, kept); !ok || m["deletedAt"] != nil {
		t.Errorf("the default list must have the active member with deletedAt null: %v", m)
	}
	deleted := e.list(admin, "?status=deleted")
	if m, ok := has(deleted, gone); !ok || m["deletedAt"] == nil {
		t.Errorf("the deleted list must have the deleted member with deletedAt set: %v", m)
	}
	if _, ok := has(deleted, kept); ok {
		t.Errorf("the deleted list must not have an active member")
	}
	if _, ok := has(e.list(admin, "?status=active"), kept); !ok {
		t.Errorf("?status=active is the same as the default list")
	}
}

func TestMemberList_DeletedFilterIsAdminOnly(t *testing.T) {
	e := newAPIEnv(t)
	member := e.person("Filter Member", model.RoleMember)
	admin := e.person("Filter Admin", model.RoleAdmin)
	status(t, e.do("GET", "/api/members?status=deleted", "", &member, ""), 403)
	status(t, e.do("GET", "/api/members", "", &member, ""), 403)
	status(t, e.do("GET", "/api/members?status=everything", "", &admin, ""), 400)
}

func TestRestore_AdminRestoresMember(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Restore Admin", model.RoleAdmin)
	victim := e.person("Restore Victim", model.RoleMember)
	status(t, e.act("DELETE", e.memberPath(victim.user, ""), "", admin), 204)

	rec := e.act("POST", e.memberPath(victim.user, "/restore"), "", admin)
	status(t, rec, 200)
	if m := object(t, rec); m["deletedAt"] != nil || m["email"] != victim.user.Email {
		t.Errorf("the reply must be the restored member: %v", m)
	}
	if row := e.f.Row(t, victim.user.ID); row.DeletedAt != nil || row.DeletedBy != nil {
		t.Errorf("deleted_at and deleted_by must be cleared: %+v", row)
	}
	if _, ok := has(e.list(admin, ""), victim.user); !ok {
		t.Errorf("the restored member must be back in the list")
	}
	// Their old session was ended with the delete; a new one works at once.
	status(t, e.do("GET", "/api/me", "", &victim, ""), 401)
	again := who{user: victim.user, session: e.f.Session(t, victim.user.ID)}
	status(t, e.do("GET", "/api/me", "", &again, ""), 200)
}

func TestRestore_EmailTakenIs409(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Taken Admin", model.RoleAdmin)
	victim := e.f.User(t, "Taken Victim", model.RoleMember)
	other := e.f.User(t, "Taken Other", model.RoleMember)
	status(t, e.act("DELETE", e.memberPath(victim, ""), "", admin), 204)
	body, _ := json.Marshal(map[string]string{"email": strings.ToUpper(victim.Email)}) // another member takes the email
	status(t, e.act("PATCH", e.memberPath(other, ""), string(body), admin), 200)

	rec := e.act("POST", e.memberPath(victim, "/restore"), "", admin)
	status(t, rec, 409)
	if m := refusedBody(t, rec); m["field"] != "email" {
		t.Errorf("a 409 names the email field: %v", m)
	}
	if e.f.Row(t, victim.ID).DeletedAt == nil {
		t.Errorf("a refused restore must leave the member deleted")
	}
}

func TestRestore_ActiveMemberIsNotFound(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Active Restore Admin", model.RoleAdmin)
	active := e.f.User(t, "Still Active", model.RoleMember)
	status(t, e.act("POST", e.memberPath(active, "/restore"), "", admin), 404)
	status(t, e.act("POST", "/api/members/2000000000/restore", "", admin), 404)
}

func TestRoutes_WrongMethodIsRefused(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Method Admin", model.RoleAdmin)
	for _, route := range []struct{ method, path string }{{"PUT", "/api/members/1"}, {"DELETE", "/api/members"}, {"PUT", "/api/members"}, {"GET", "/api/members/1/restore"}, {"GET", "/api/members/1/permanent"}, {"POST", "/api/members/1/permanent"}} {
		if rec := e.act(route.method, route.path, "{}", admin); rec.Code != 405 && rec.Code != 404 {
			t.Errorf("%s %s: status %d, want 405 or 404", route.method, route.path, rec.Code)
		}
	}
}
