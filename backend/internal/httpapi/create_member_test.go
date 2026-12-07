package httpapi

import (
	"encoding/json"
	"strconv"
	"strings"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/testutil"
)

// "Add user": POST /api/members. Every test uses mock emails that the fixture removes afterwards.

const newPassword = "mock-new-user-password"

// createBody is the JSON a browser would send; the password is a mock value.
func createJSON(name, email, role, password string) string {
	b, _ := json.Marshal(map[string]string{"displayName": name, "email": email, "role": role, "password": password})
	return string(b)
}

// newEmail is a mock email that is removed when the test ends.
func (e *apiEnv) newEmail(name string) string {
	e.t.Helper()
	email := e.f.Email(name)
	e.f.ForgetEmail(e.t, email)
	return email
}

// The Admin adds a member: 201 with the member (no password, no hash), the member is in the list,
// and the member can sign in with the password the Admin chose.
func TestCreateMember_AdminAddsAMember(t *testing.T) {
	e := newAPIEnv(t)
	logs := captureLog(t)
	admin := e.person("Create Admin", model.RoleAdmin)
	email := e.newEmail("created member")

	rec := e.act("POST", "/api/members", createJSON("  New Person  ", email, "member", newPassword), admin)
	status(t, rec, 201)
	got := object(t, rec)
	if got["email"] != email || got["displayName"] != "New Person" || got["role"] != "member" || got["id"] == nil {
		t.Errorf("created member = %v (the display name must be trimmed)", got)
	}
	for _, secret := range []string{newPassword, "password", "$2"} {
		if strings.Contains(rec.Body.String(), secret) || strings.Contains(logs.String(), secret) {
			t.Errorf("the reply or the log contains %q", secret)
		}
	}

	listed := false
	for _, m := range e.list(admin, "") {
		listed = listed || m["email"] == email
	}
	if !listed {
		t.Error("the new member is not in the member list")
	}

	signIn := e.postLogin(credentials(email, newPassword), nil)
	status(t, signIn, 200)
	if e.postLogin(credentials(email, newPassword+"x"), nil).Code != 401 {
		t.Error("a wrong password signed the new member in")
	}
}

// An email from any domain can be added (the primemanpower.jp-only rule was removed): the member
// is created and can sign in.
func TestCreateMember_EmailInAnyDomain(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Create Admin Domain", model.RoleAdmin)
	for _, domain := range []string{"example.com", "gmail.com", "sub.primemanpower.jp", "university.ac.jp"} {
		email := strings.Replace(e.f.Email("any domain "+domain), "@primemanpower.jp", "@"+domain, 1)
		e.f.ForgetEmail(t, email)
		status(t, e.act("POST", "/api/members", createJSON("Any Domain", email, "member", newPassword), admin), 201)
		status(t, e.postLogin(credentials(email, newPassword), nil), 200)
	}
}

func TestCreateMember_CanAddAnAdmin(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Create Admin Two", model.RoleAdmin)
	email := e.newEmail("created admin")

	status(t, e.act("POST", "/api/members", createJSON("New Admin", email, "admin", newPassword), admin), 201)
	status(t, e.postLogin(credentials(email, newPassword), nil), 200)
}

// A Member may not add anyone, even with their own valid CSRF token, and nothing is created.
func TestCreateMember_MemberForbidden(t *testing.T) {
	e := newAPIEnv(t)
	member := e.person("Create Member", model.RoleMember)
	email := e.newEmail("refused member")

	rec := e.act("POST", "/api/members", createJSON("Nope", email, "admin", newPassword), member)
	status(t, rec, 403)
	refusedBody(t, rec)
	status(t, e.postLogin(credentials(email, newPassword), nil), 401)
}

// S5: no token, a wrong token and another session's token are all refused and nothing is created.
func TestCreateMember_CSRF(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Create Csrf Admin", model.RoleAdmin)
	other := e.person("Create Csrf Other", model.RoleAdmin)
	email := e.newEmail("csrf member")

	for name, token := range map[string]string{"no token": "", "wrong token": "wrong", "another session's token": other.session.CSRF} {
		rec := e.do("POST", "/api/members", createJSON("Csrf", email, "member", newPassword), &admin, token)
		if rec.Code != 403 {
			t.Errorf("%s: status %d, want 403", name, rec.Code)
		}
		refusedBody(t, rec)
	}
	status(t, e.postLogin(credentials(email, newPassword), nil), 401)
}

// Every field is required and checked; each failure is a 400 that names the field, and adds nothing.
func TestCreateMember_Validation(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Create Validation Admin", model.RoleAdmin)
	email := e.newEmail("invalid member")

	cases := map[string]struct{ body, field string }{
		"no name":                 {createJSON("", email, "member", newPassword), "displayName"},
		"blank name":              {createJSON("   ", email, "member", newPassword), "displayName"},
		"name over 100":           {createJSON(strings.Repeat("a", 101), email, "member", newPassword), "displayName"},
		"no email":                {createJSON("Ok", "", "member", newPassword), "email"},
		"email without @":         {createJSON("Ok", "not-an-email", "member", newPassword), "email"},
		"email with space":        {createJSON("Ok", "a b@test.example", "member", newPassword), "email"},
		"email over 254":          {createJSON("Ok", strings.Repeat("a", 250)+"@b.cc", "member", newPassword), "email"},
		"email with padding":      {createJSON("Ok", " "+email+" ", "member", newPassword), "email"},
		"no role":                 {createJSON("Ok", email, "", newPassword), "role"},
		"unknown role":            {createJSON("Ok", email, "superuser", newPassword), "role"},
		"no password":             {createJSON("Ok", email, "member", ""), "password"},
		"password 11 bytes":       {createJSON("Ok", email, "member", strings.Repeat("a", 11)), "password"},
		"password 73 bytes":       {createJSON("Ok", email, "member", strings.Repeat("a", 73)), "password"},
	}
	for name, c := range cases {
		rec := e.act("POST", "/api/members", c.body, admin)
		if rec.Code != 400 {
			t.Errorf("%s: status %d, want 400; body %s", name, rec.Code, rec.Body.String())
			continue
		}
		if got := refusedBody(t, rec)["field"]; got != c.field {
			t.Errorf("%s: field %v, want %s", name, got, c.field)
		}
		if strings.Contains(rec.Body.String(), newPassword) {
			t.Errorf("%s: the reply echoes the password", name)
		}
	}
	status(t, e.postLogin(credentials(email, newPassword), nil), 401) // nothing was created
}

// A password of exactly 12 and exactly 72 bytes is accepted: the edges of the rule.
func TestCreateMember_PasswordLengthEdges(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Create Edge Admin", model.RoleAdmin)
	for _, n := range []int{12, 72} {
		email := e.newEmail("edge member " + strconv.Itoa(n))
		password := strings.Repeat("p", n)
		status(t, e.act("POST", "/api/members", createJSON("Edge", email, "member", password), admin), 201)
		status(t, e.postLogin(credentials(email, password), nil), 200)
	}
}

// R3: an email already used by an active member is a 409, ignoring case; the first member is not
// changed. A deleted member's email can be used again.
func TestCreateMember_DuplicateEmail(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Create Dup Admin", model.RoleAdmin)
	holder := e.f.User(t, "Create Dup Holder", model.RoleMember)
	before := e.f.Row(t, holder.ID)

	for _, email := range []string{holder.Email, strings.ToUpper(holder.Email)} {
		rec := e.act("POST", "/api/members", createJSON("Copy", email, "member", newPassword), admin)
		status(t, rec, 409)
		if refusedBody(t, rec)["field"] != "email" {
			t.Error("the 409 must name the email field")
		}
	}
	if !testutil.Same(e.f.Row(t, holder.ID), before) {
		t.Error("a refused duplicate changed the existing member")
	}

	gone := e.f.User(t, "Create Dup Gone", model.RoleMember)
	status(t, e.act("DELETE", e.memberPath(gone, ""), "", admin), 204)
	e.f.ForgetEmail(t, gone.Email)
	status(t, e.act("POST", "/api/members", createJSON("Again", gone.Email, "member", newPassword), admin), 201)
}

// S8: the strict decoder refuses fields a client must not set, and anything that is not one JSON object.
func TestCreateMember_UnknownFieldsRefused(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Create Strict Admin", model.RoleAdmin)
	email := e.newEmail("strict member")
	ok := `"displayName":"Ok","email":"` + email + `","role":"member","password":"` + newPassword + `"`
	for _, body := range []string{
		`{` + ok + `,"password_hash":"$2b$12$x"}`, `{` + ok + `,"id":999}`, `{` + ok + `,"isAdmin":true}`,
		`{` + ok + `,"deletedAt":null}`, `{"displayName":5}`, `not json`, ``, `{`, `[1]`, `"x"`, `{}`,
		`{` + ok + `} {` + ok + `}`, `{"displayName":"` + strings.Repeat("a", 70_000) + `"}`,
	} {
		rec := e.act("POST", "/api/members", body, admin)
		status(t, rec, 400)
		refusedBody(t, rec)
	}
	status(t, e.postLogin(credentials(email, newPassword), nil), 401)
}

// S6, S7: SQL and HTML in the name are stored as text, and the table survives.
func TestCreateMember_InjectionAndHTMLAreData(t *testing.T) {
	e := newAPIEnv(t)
	admin := e.person("Create Inject Admin", model.RoleAdmin)
	for i, name := range []string{`'; DROP TABLE users; --`, `<img src=x onerror=alert(1)>`} {
		email := e.newEmail("inject member " + string(rune('a'+i)))
		rec := e.act("POST", "/api/members", createJSON(name, email, "member", newPassword), admin)
		status(t, rec, 201)
		if object(t, rec)["displayName"] != name {
			t.Errorf("the name %q was not stored as typed", name)
		}
	}
	status(t, e.act("GET", "/api/members", "", admin), 200)
}
