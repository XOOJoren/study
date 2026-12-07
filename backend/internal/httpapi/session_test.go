package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/service"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/store"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/testutil"
)

// UC1 (sign in) and UC2 (sign out) through real HTTP requests, the real service and the TEST
// database. Passwords here are mock values made up for the tests.

const mockPassword = "mock-password-for-tests"

// signInUser creates a mock user who can sign in with mockPassword.
func (e *apiEnv) signInUser(name string, role model.Role) (email string, id int64) {
	e.t.Helper()
	hash, err := e.svc.HashPassword(mockPassword)
	if err != nil {
		e.t.Fatal(err)
	}
	u := e.f.UserWithHash(e.t, name, role, hash)
	return u.Email, u.ID
}

// postLogin sends a sign-in as the browser does, with the JSON header.
func (e *apiEnv) postLogin(body string, headers map[string]string) *httptest.ResponseRecorder {
	e.t.Helper()
	r := httptest.NewRequest("POST", "/api/login", strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		r.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	e.router.ServeHTTP(rec, r)
	return rec
}

// asSession wraps a cookie value (and a CSRF token) the way the fixture does, so do() can send it.
func asSession(id, csrf string) testutil.Session { return testutil.Session{ID: id, CSRF: csrf} }

// captureLog collects what the server logs during the test and restores the log afterwards.
func captureLog(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	previous := log.Writer()
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(previous) })
	return &buf
}

func credentials(email, password string) string {
	b, _ := json.Marshal(map[string]string{"email": email, "password": password})
	return string(b)
}

func sessionCookieOf(t *testing.T, rec *httptest.ResponseRecorder) *http.Cookie {
	t.Helper()
	for _, c := range rec.Result().Cookies() {
		if c.Name == SessionCookie {
			return c
		}
	}
	t.Fatal("the response sets no session cookie")
	return nil
}

func noSessionCookie(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	if v := rec.Header().Get("Set-Cookie"); v != "" {
		t.Errorf("the response must not set a cookie, it sets %q", v)
	}
}

// UC1: the right credentials give 200, a session cookie that works on /api/me, and nothing
// secret in the body.
func TestLogin_Success(t *testing.T) {
	e := newAPIEnv(t)
	email, id := e.signInUser("Api Login", model.RoleMember)

	rec := e.postLogin(credentials(email, mockPassword), nil)
	status(t, rec, 200)
	if strings.TrimSpace(rec.Body.String()) != "{}" {
		t.Errorf("the sign-in body is %q, want {}", rec.Body.String())
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Error("the sign-in reply must not be cached")
	}
	cookie := sessionCookieOf(t, rec)
	if len(cookie.Value) != 43 || !e.f.SessionExists(t, cookie.Value) {
		t.Fatalf("cookie value %q is not a stored 43-character session id", cookie.Value)
	}

	me := e.do("GET", "/api/me", "", &who{session: asSession(cookie.Value, "")}, "")
	status(t, me, 200)
	got := object(t, me)
	if got["email"] != email || got["id"] != float64(id) || got["csrfToken"] == "" {
		t.Errorf("/api/me after sign-in returned %v", got)
	}
}

// The cookie is HttpOnly and SameSite=Lax, lasts 9 hours (32400 seconds), and has Secure only
// when the request came over HTTPS (S4; the PR explains why not over plain http).
func TestLogin_CookieFlags(t *testing.T) {
	e := newAPIEnv(t)
	email, _ := e.signInUser("Cookie Flags", model.RoleMember)

	plain := sessionCookieOf(t, e.postLogin(credentials(email, mockPassword), nil))
	if !plain.HttpOnly || plain.SameSite != http.SameSiteLaxMode || plain.Path != "/" || plain.MaxAge != 32400 {
		t.Errorf("cookie = HttpOnly %v SameSite %v Path %q Max-Age %d", plain.HttpOnly, plain.SameSite, plain.Path, plain.MaxAge)
	}
	if plain.Secure {
		t.Error("Secure must not be set on plain http (local development)")
	}

	behindProxy := sessionCookieOf(t, e.postLogin(credentials(email, mockPassword), map[string]string{"X-Forwarded-Proto": "https"}))
	if !behindProxy.Secure || !behindProxy.HttpOnly || behindProxy.SameSite != http.SameSiteLaxMode {
		t.Errorf("over HTTPS the cookie must be Secure, HttpOnly and Lax: %+v", behindProxy)
	}

	direct := httptest.NewRequest("POST", "https://example.test/api/login", strings.NewReader(credentials(email, mockPassword)))
	direct.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	e.router.ServeHTTP(rec, direct)
	if !sessionCookieOf(t, rec).Secure {
		t.Error("a TLS request must get a Secure cookie")
	}
}

// UC1 / S6: a wrong password and an unknown email get the same status and the same body, set no
// cookie and create no session.
func TestLogin_WrongPasswordAndUnknownEmailAreIdentical(t *testing.T) {
	e := newAPIEnv(t)
	email, id := e.signInUser("Api Wrong", model.RoleMember)

	wrong := e.postLogin(credentials(email, "wrong-password-here"), nil)
	unknown := e.postLogin(credentials(e.f.Email("no one"), "wrong-password-here"), nil)
	for name, rec := range map[string]*httptest.ResponseRecorder{"wrong password": wrong, "unknown email": unknown} {
		status(t, rec, 401)
		noSessionCookie(t, rec)
		if m := refusedBody(t, rec); m["message"] != "Email or password is incorrect." {
			t.Errorf("%s: message %v", name, m["message"])
		}
	}
	if wrong.Body.String() != unknown.Body.String() {
		t.Errorf("the two bodies differ: %q and %q", wrong.Body.String(), unknown.Body.String())
	}
	if n := e.f.SessionCount(t, id); n != 0 {
		t.Errorf("%d sessions were created by failed sign-ins", n)
	}
}

// A deleted member cannot sign in, and gets the same answer as everyone else who fails.
func TestLogin_DeletedMemberIsRefused(t *testing.T) {
	e := newAPIEnv(t)
	email, id := e.signInUser("Api Deleted", model.RoleMember)
	admin := e.person("Api Deleter", model.RoleAdmin)
	status(t, e.act("DELETE", "/api/members/"+strconv.FormatInt(id, 10), "", admin), 204)

	rec := e.postLogin(credentials(email, mockPassword), nil)
	status(t, rec, 401)
	noSessionCookie(t, rec)
}

// S6: injection payloads are only data. They fail like any wrong password and break nothing.
func TestLogin_InjectionPayloadsAreData(t *testing.T) {
	e, clock := limitedEnv(t) // 21 failed sign-ins from one address would hit the rate limit (S14), so time moves on after each
	email, _ := e.signInUser("Api Inject", model.RoleMember)
	for _, payload := range []string{
		`' OR '1'='1`, `admin'--`, `'; DROP TABLE users; --`, `" OR ""="`, `<script>alert(1)</script>`, "\x00", `%00`,
	} {
		for _, body := range []string{credentials(payload, mockPassword), credentials(email, payload), credentials(payload, payload)} {
			rec := e.postLogin(body, nil)
			status(t, rec, 401)
			noSessionCookie(t, rec)
			refusedBody(t, rec)
			clock.advance(failureWindow)
		}
	}
	// The table is intact and the real user can still sign in.
	status(t, e.postLogin(credentials(email, mockPassword), nil), 200)
}

// S6: bodies that are not a well-formed sign-in are refused before any password check.
func TestLogin_MalformedRequests(t *testing.T) {
	e := newAPIEnv(t)
	email, _ := e.signInUser("Api Malformed", model.RoleMember)
	for _, body := range map[string]string{
		"not JSON":       `email=a&password=b`,
		"empty body":     ``,
		"array":          `[]`,
		"unknown field":  `{"email":"a@b.example","password":"x","role":"Admin"}`,
		"trailing value": credentials(email, mockPassword) + `{}`,
		"wrong type":     `{"email":1,"password":2}`,
		"oversized body": `{"email":"` + strings.Repeat("a", 5000) + `","password":"x"}`,
		"truncated JSON": `{"email":"a@b.example"`,
	} {
		rec := e.postLogin(body, nil)
		status(t, rec, 400)
		noSessionCookie(t, rec)
		refusedBody(t, rec)
	}
	// A body that is valid JSON but has no fields is simply a failed sign-in.
	status(t, e.postLogin(`{}`, nil), 401)
}

// A form post (what another site can send without permission) is refused: JSON only.
func TestLogin_OnlyJSON(t *testing.T) {
	e := newAPIEnv(t)
	email, _ := e.signInUser("Api Form", model.RoleMember)
	for _, ct := range []string{"application/x-www-form-urlencoded", "text/plain", "multipart/form-data", ""} {
		r := httptest.NewRequest("POST", "/api/login", strings.NewReader(credentials(email, mockPassword)))
		if ct != "" {
			r.Header.Set("Content-Type", ct)
		}
		rec := httptest.NewRecorder()
		e.router.ServeHTTP(rec, r)
		status(t, rec, 415)
		noSessionCookie(t, rec)
	}
	// JSON with a charset parameter is still JSON.
	r := httptest.NewRequest("POST", "/api/login", strings.NewReader(credentials(email, mockPassword)))
	r.Header.Set("Content-Type", "application/json; charset=utf-8")
	rec := httptest.NewRecorder()
	e.router.ServeHTTP(rec, r)
	status(t, rec, 200)
}

func TestLogin_OnlyPOST(t *testing.T) {
	e := newAPIEnv(t)
	for _, method := range []string{"GET", "PUT", "DELETE", "PATCH"} {
		rec := e.do(method, "/api/login", "", nil, "")
		if rec.Code != 405 && rec.Code != 404 {
			t.Errorf("%s /api/login: status %d, want 405", method, rec.Code)
		}
		noSessionCookie(t, rec)
	}
}

// S2: /api/me with no cookie, a random cookie, a tampered cookie or an expired one is the same
// generic 401.
func TestMe_BadCookiesAreTheSameGeneric401(t *testing.T) {
	e := newAPIEnv(t)
	email, _ := e.signInUser("Api Tamper", model.RoleMember)
	real := sessionCookieOf(t, e.postLogin(credentials(email, mockPassword), nil)).Value
	owner := e.f.User(t, "Api Expired Owner", model.RoleMember)
	expired := e.f.ExpiredSession(t, owner.ID).ID

	tampered := real[:len(real)-1] + map[bool]string{true: "B", false: "A"}[real[len(real)-1] == 'A']
	var first string
	for name, value := range map[string]string{
		"no cookie": "", "random": "not-a-real-session", "tampered": tampered, "upper-cased": strings.ToUpper(real),
		"too long": strings.Repeat("a", 5000), "expired": expired, "sql": "' OR '1'='1",
	} {
		r := httptest.NewRequest("GET", "/api/me", nil)
		if value != "" {
			r.AddCookie(&http.Cookie{Name: SessionCookie, Value: value})
		}
		rec := httptest.NewRecorder()
		e.router.ServeHTTP(rec, r)
		if rec.Code != 401 {
			t.Errorf("%s: status %d, want 401", name, rec.Code)
		}
		if m := refusedBody(t, rec); m["message"] != "You are not signed in." {
			t.Errorf("%s: message %v", name, m["message"])
		}
		if first == "" {
			first = rec.Body.String()
		} else if rec.Body.String() != first {
			t.Errorf("%s: the 401 body differs from the others", name)
		}
	}
}

// UC2: sign out ends the session on the server. Replaying the old cookie gets 401 afterwards,
// and the browser is told to drop it.
func TestLogout_EndsTheSessionOnTheServer(t *testing.T) {
	e := newAPIEnv(t)
	email, id := e.signInUser("Api Logout", model.RoleMember)
	login := e.postLogin(credentials(email, mockPassword), nil)
	cookie := sessionCookieOf(t, login)
	me := object(t, e.do("GET", "/api/me", "", &who{session: asSession(cookie.Value, "")}, ""))
	csrf, _ := me["csrfToken"].(string)

	out := e.do("POST", "/api/logout", "", &who{session: asSession(cookie.Value, csrf)}, csrf)
	status(t, out, 204)
	if out.Body.Len() != 0 {
		t.Errorf("a 204 has a body: %q", out.Body.String())
	}
	gone := sessionCookieOf(t, out)
	if gone.MaxAge >= 0 || gone.Value != "" || !gone.HttpOnly {
		t.Errorf("the logout cookie must be an expired, empty, HttpOnly one: %+v", gone)
	}
	if e.f.SessionExists(t, cookie.Value) || e.f.SessionCount(t, id) != 0 {
		t.Error("the session is still stored after sign out")
	}
	// Replaying the old cookie.
	for _, req := range []struct{ method, path string }{{"GET", "/api/me"}, {"GET", "/api/members"}, {"POST", "/api/logout"}} {
		rec := e.do(req.method, req.path, "", &who{session: asSession(cookie.Value, csrf)}, csrf)
		if rec.Code != 401 {
			t.Errorf("replaying the old cookie on %s %s: status %d, want 401", req.method, req.path, rec.Code)
		}
	}
}

// S5: sign out without the right CSRF token is 403 and the user stays signed in.
func TestLogout_RequiresTheCSRFToken(t *testing.T) {
	e := newAPIEnv(t)
	member := e.person("Api Csrf", model.RoleMember)
	other := e.person("Api Csrf Other", model.RoleMember)
	for name, token := range map[string]string{
		"none": "", "wrong": "not-the-token", "another session's": other.session.CSRF, "the session id instead": member.session.ID,
		"token with a suffix": member.session.CSRF + "x", "token cut short": member.session.CSRF[:10],
	} {
		rec := e.do("POST", "/api/logout", "", &member, token)
		status(t, rec, 403)
		refusedBody(t, rec)
		if !e.f.SessionExists(t, member.session.ID) {
			t.Fatalf("%s: the session was ended by a refused sign out", name)
		}
	}
	status(t, e.do("GET", "/api/me", "", &member, ""), 200)
	status(t, e.act("POST", "/api/logout", "", member), 204)
}

// Sign out with no cookie at all is 401, not a crash and not a success.
func TestLogout_AnonymousIs401(t *testing.T) {
	e := newAPIEnv(t)
	status(t, e.do("POST", "/api/logout", "", nil, ""), 401)
	status(t, e.do("POST", "/api/logout", "", nil, "some-token"), 401)
}

// Two browsers: signing out of one leaves the other signed in.
func TestLogout_LeavesOtherSessionsAlone(t *testing.T) {
	e := newAPIEnv(t)
	email, _ := e.signInUser("Api Two Browsers", model.RoleMember)
	a := sessionCookieOf(t, e.postLogin(credentials(email, mockPassword), nil)).Value
	b := sessionCookieOf(t, e.postLogin(credentials(email, mockPassword), nil)).Value
	csrfA := object(t, e.do("GET", "/api/me", "", &who{session: asSession(a, "")}, ""))["csrfToken"].(string)

	status(t, e.do("POST", "/api/logout", "", &who{session: asSession(a, csrfA)}, csrfA), 204)
	status(t, e.do("GET", "/api/me", "", &who{session: asSession(b, "")}, ""), 200)
	status(t, e.do("GET", "/api/me", "", &who{session: asSession(a, "")}, ""), 401)
}

// S10: nothing about a password or a hash reaches a response or the log, on success or failure.
func TestLogin_NoPasswordOrHashInResponsesOrLog(t *testing.T) {
	e := newAPIEnv(t)
	email, id := e.signInUser("Api Secrets", model.RoleAdmin)
	var hash string
	if err := e.f.Pool().QueryRow(context.Background(), `SELECT password_hash FROM users WHERE id = $1`, id).Scan(&hash); err != nil {
		t.Fatal(err)
	}

	logged := captureLog(t)

	wrongPassword := "a-wrong-password-9"
	var bodies []string
	collect := func(rec *httptest.ResponseRecorder) {
		bodies = append(bodies, rec.Body.String(), rec.Header().Get("Set-Cookie"))
	}
	collect(e.postLogin(credentials(email, wrongPassword), nil))
	ok := e.postLogin(credentials(email, mockPassword), nil)
	collect(ok)
	s := asSession(sessionCookieOf(t, ok).Value, "")
	collect(e.do("GET", "/api/me", "", &who{session: s}, ""))
	collect(e.do("GET", "/api/members", "", &who{session: s}, ""))
	collect(e.postLogin(`{"email":`, nil)) // a malformed body that contains the start of a sign-in

	for _, text := range append(bodies, logged.String()) {
		for _, secret := range []string{mockPassword, wrongPassword, hash, "$2a$", "$2b$", "password_hash", "passwordHash"} {
			if strings.Contains(text, secret) {
				t.Errorf("%q appears in a response or the log: %.120s", secret, text)
			}
		}
	}
}

// S11: every response carries the security headers, including errors and the sign-in itself.
func TestSecurityHeaders_OnEveryResponse(t *testing.T) {
	e := newAPIEnv(t)
	email, _ := e.signInUser("Api Headers", model.RoleMember)
	member := e.person("Api Headers Session", model.RoleMember)
	for name, rec := range map[string]*httptest.ResponseRecorder{
		"sign in ok":    e.postLogin(credentials(email, mockPassword), nil),
		"sign in fail":  e.postLogin(credentials(email, "wrong"), nil),
		"sign in 415":   e.do("POST", "/api/login", "x", nil, ""),
		"me":            e.do("GET", "/api/me", "", &member, ""),
		"me 401":        e.do("GET", "/api/me", "", nil, ""),
		"logout":        e.act("POST", "/api/logout", "", member),
		"unknown route": e.do("GET", "/api/nothing", "", nil, ""),
		"health":        e.do("GET", "/api/health", "", nil, ""),
	} {
		want := map[string]string{
			"X-Content-Type-Options":  "nosniff",
			"X-Frame-Options":         "DENY",
			"Referrer-Policy":         "no-referrer",
			"Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
		}
		for header, value := range want {
			if got := rec.Header().Get(header); got != value {
				t.Errorf("%s: %s = %q, want %q", name, header, got, value)
			}
		}
	}
}

// S12: the API never opts in to other origins, and answers a preflight without granting anything.
func TestNoCrossOriginAccess(t *testing.T) {
	e := newAPIEnv(t)
	for _, req := range []struct{ method, path string }{{"POST", "/api/login"}, {"GET", "/api/me"}, {"POST", "/api/logout"}, {"OPTIONS", "/api/login"}} {
		r := httptest.NewRequest(req.method, req.path, strings.NewReader("{}"))
		r.Header.Set("Origin", "https://evil.example")
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Access-Control-Request-Method", "POST")
		rec := httptest.NewRecorder()
		e.router.ServeHTTP(rec, r)
		for h := range rec.Header() {
			if strings.HasPrefix(h, "Access-Control-") {
				t.Errorf("%s %s sets %s", req.method, req.path, h)
			}
		}
	}
}

// S13: with the database down, sign in and sign out give a generic 500 and no cookie.
func TestLogin_DatabaseDownIsGeneric(t *testing.T) {
	e := newAPIEnv(t)
	email, _ := e.signInUser("Api Down", model.RoleMember)
	member := e.person("Api Down Session", model.RoleMember)
	db, err := store.Open(context.Background(), e.f.URL())
	if err != nil {
		t.Fatal(err)
	}
	router := NewRouter(db, service.New(db))
	db.Close()

	logged := captureLog(t)

	login := httptest.NewRequest("POST", "/api/login", strings.NewReader(credentials(email, mockPassword)))
	login.Header.Set("Content-Type", "application/json")
	logout := httptest.NewRequest("POST", "/api/logout", nil)
	logout.AddCookie(&http.Cookie{Name: SessionCookie, Value: member.session.ID})
	logout.Header.Set("X-CSRF-Token", member.session.CSRF)
	for name, r := range map[string]*http.Request{"login": login, "logout": logout} {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, r)
		if rec.Code != 500 {
			t.Errorf("%s: status %d, want 500", name, rec.Code)
		}
		if m := refusedBody(t, rec); m["message"] != "Something went wrong. Try again in a moment." {
			t.Errorf("%s: message %v is not the generic one", name, m["message"])
		}
		noSessionCookie(t, rec)
	}
	if strings.Contains(logged.String(), mockPassword) {
		t.Error("the password was logged")
	}
}
