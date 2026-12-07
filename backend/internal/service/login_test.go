package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"golang.org/x/crypto/bcrypt"
)

const goodPassword = "correct horse battery staple"

// member creates a mock user who can really sign in with goodPassword.
func (e *env) member(name string, role model.Role) (u struct {
	ID    int64
	Email string
}) {
	e.t.Helper()
	hash, err := e.svc.HashPassword(goodPassword)
	if err != nil {
		e.t.Fatalf("HashPassword: %v", err)
	}
	m := e.f.UserWithHash(e.t, name, role, hash)
	u.ID, u.Email = m.ID, m.Email
	return u
}

// UC1: the right email and password start a session that ends exactly nine hours later (R2).
func TestLogin_StartsANineHourSession(t *testing.T) {
	e := newEnv(t)
	u := e.member("Login Ok", model.RoleMember)

	s, err := e.svc.Login(context.Background(), u.Email, goodPassword)
	if err != nil {
		t.Fatalf("Login: %v", err)
	}
	if !e.f.SessionExists(t, s.ID) {
		t.Fatal("Login returned a session that is not stored")
	}
	if got := s.ExpiresAt.Sub(s.CreatedAt); got != 9*time.Hour {
		t.Errorf("the session lasts %v, want exactly 9h", got)
	}
	created, expires := e.f.SessionTimes(t, s.ID)
	if expires.Sub(created) != 9*time.Hour {
		t.Errorf("the stored session lasts %v, want 9h", expires.Sub(created))
	}
	if len(s.ID) != 43 || len(s.CSRFToken) != 43 || s.ID == s.CSRFToken {
		t.Errorf("session id %q and CSRF token %q must be two different 43-character random values", s.ID, s.CSRFToken)
	}
}

// The email is compared ignoring case (R3), so a person who types it in capitals still gets in.
func TestLogin_EmailIgnoresCase(t *testing.T) {
	e := newEnv(t)
	u := e.member("Case Insensitive", model.RoleMember)
	if _, err := e.svc.Login(context.Background(), strings.ToUpper(u.Email), goodPassword); err != nil {
		t.Errorf("Login with the email in capitals: %v", err)
	}
}

// Two sign-ins never share an id or a token, and each makes its own session.
func TestLogin_EverySessionIsDifferent(t *testing.T) {
	e := newEnv(t)
	u := e.member("Twice", model.RoleMember)
	ids, tokens := map[string]bool{}, map[string]bool{}
	for i := 0; i < 5; i++ {
		s, err := e.svc.Login(context.Background(), u.Email, goodPassword)
		if err != nil {
			t.Fatal(err)
		}
		ids[s.ID], tokens[s.CSRFToken] = true, true
	}
	if len(ids) != 5 || len(tokens) != 5 || e.f.SessionCount(t, u.ID) != 5 {
		t.Errorf("5 sign-ins gave %d ids, %d tokens, %d stored sessions", len(ids), len(tokens), e.f.SessionCount(t, u.ID))
	}
}

// UC1 / S6: a wrong password, an unknown email, a deleted member and unusable input all give the
// same error and start no session.
func TestLogin_EveryFailureIsTheSameError(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	u := e.member("Real Member", model.RoleMember)
	gone := e.member("Deleted Member", model.RoleMember)
	admin := e.person("Some Admin", model.RoleAdmin)
	if err := e.svc.DeleteMember(ctx, admin.actor, gone.ID); err != nil {
		t.Fatalf("DeleteMember: %v", err)
	}
	before := e.f.SessionCount(t, u.ID) + e.f.SessionCount(t, gone.ID)

	cases := []struct{ name, email, password string }{
		{"wrong password", u.Email, "not the password"},
		{"unknown email", e.f.Email("nobody"), goodPassword},
		{"deleted member with the right password", gone.Email, goodPassword},
		{"empty email", "", goodPassword},
		{"empty password", u.Email, ""},
		{"email too long", strings.Repeat("a", 255) + "@x.example", goodPassword},
		{"password longer than bcrypt reads", u.Email, goodPassword + strings.Repeat("x", 80)},
		{"invalid UTF-8 email", "\xff\xfe@x.example", goodPassword},
		{"NUL byte in the email", "a\x00b@x.example", goodPassword},
		{"SQL in the email", "' OR '1'='1", goodPassword},
		{"SQL in the password", u.Email, "' OR '1'='1"},
	}
	for _, c := range cases {
		s, err := e.svc.Login(ctx, c.email, c.password)
		if !errors.Is(err, ErrInvalidCredentials) {
			t.Errorf("%s: error %v, want ErrInvalidCredentials", c.name, err)
		}
		if s.ID != "" {
			t.Errorf("%s: a session id came back", c.name)
		}
	}
	if after := e.f.SessionCount(t, u.ID) + e.f.SessionCount(t, gone.ID); after != before {
		t.Errorf("failed sign-ins created %d sessions", after-before)
	}
}

// A password of exactly 72 bytes is the longest bcrypt reads, and still works.
func TestLogin_LongestAcceptedPassword(t *testing.T) {
	e := newEnv(t)
	long := strings.Repeat("p", 72)
	hash, err := e.svc.HashPassword(long)
	if err != nil {
		t.Fatal(err)
	}
	u := e.f.UserWithHash(t, "Long Password", model.RoleMember, hash)
	if _, err := e.svc.Login(context.Background(), u.Email, long); err != nil {
		t.Errorf("a 72-byte password: %v", err)
	}
}

// bcrypt reads only the first 72 bytes. A longer password must not sign in as its own first 72
// bytes, or two different passwords would open the same account.
func TestLogin_PasswordIsNotSilentlyTruncated(t *testing.T) {
	e := newEnv(t)
	first72 := strings.Repeat("p", 72)
	hash, err := e.svc.HashPassword(first72)
	if err != nil {
		t.Fatal(err)
	}
	u := e.f.UserWithHash(t, "Truncation", model.RoleMember, hash)
	if _, err := e.svc.Login(context.Background(), u.Email, first72+"extra"); !errors.Is(err, ErrInvalidCredentials) {
		t.Errorf("a 77-byte password signed in as its first 72 bytes: %v", err)
	}
}

// Passwords are stored only as bcrypt hashes with a random salt: the same password hashes to two
// different values, both of which check out.
func TestHashPassword_SaltedBcrypt(t *testing.T) {
	e := newEnv(t)
	a, _ := e.svc.HashPassword(goodPassword)
	b, _ := e.svc.HashPassword(goodPassword)
	if a == b || !strings.HasPrefix(a, "$2") || strings.Contains(a, goodPassword) {
		t.Errorf("hash %q is not a salted bcrypt hash", a)
	}
	if bcrypt.CompareHashAndPassword([]byte(a), []byte(goodPassword)) != nil || bcrypt.CompareHashAndPassword([]byte(b), []byte(goodPassword)) != nil {
		t.Error("a hash does not check out against its own password")
	}
	if cost, _ := bcrypt.Cost([]byte(New(e.svc.db).dummyHash)); cost != DefaultPasswordCost {
		t.Errorf("the default cost is %d, want %d", cost, DefaultPasswordCost)
	}
}

// R2, proven without waiting: with a clock that can be moved, the session still works one second
// before the nine hours are up and is refused when they are.
func TestSession_ExpiresAfterNineHours(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	u := e.member("Expiring", model.RoleMember)
	start := time.Now().Truncate(time.Microsecond)
	now := start
	clocked := e.svc.WithClock(func() time.Time { return now })

	s, err := clocked.Login(ctx, u.Email, goodPassword)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		at   time.Duration
		live bool
	}{
		{0, true}, {time.Hour, true}, {8 * time.Hour, true}, {9*time.Hour - time.Second, true}, {9 * time.Hour, false}, {9*time.Hour + time.Second, false}, {24 * time.Hour, false},
	} {
		now = start.Add(c.at)
		_, err := clocked.Authenticate(ctx, s.ID)
		if c.live && err != nil {
			t.Errorf("at +%v the session was refused: %v", c.at, err)
		}
		if !c.live && !errors.Is(err, ErrUnauthenticated) {
			t.Errorf("at +%v the session was accepted (err %v)", c.at, err)
		}
	}
}

// The session is absolute: using it does not push its end back (R2).
func TestSession_UseDoesNotExtendIt(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	u := e.member("Busy", model.RoleMember)
	s, err := e.svc.Login(ctx, u.Email, goodPassword)
	if err != nil {
		t.Fatal(err)
	}
	_, before := e.f.SessionTimes(t, s.ID)
	for i := 0; i < 3; i++ {
		if _, err := e.svc.Authenticate(ctx, s.ID); err != nil {
			t.Fatal(err)
		}
	}
	if _, after := e.f.SessionTimes(t, s.ID); !after.Equal(before) {
		t.Errorf("the end moved from %v to %v", before, after)
	}
}

// UC2: Logout ends the session on the server, so the same id is refused from then on, and it does
// not touch the user's other session.
func TestLogout_EndsOnlyThisSession(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	u := e.member("Logout Person", model.RoleMember)
	first, err := e.svc.Login(ctx, u.Email, goodPassword)
	if err != nil {
		t.Fatal(err)
	}
	second, err := e.svc.Login(ctx, u.Email, goodPassword)
	if err != nil {
		t.Fatal(err)
	}
	actor, err := e.svc.Authenticate(ctx, first.ID)
	if err != nil {
		t.Fatal(err)
	}

	if err := e.svc.Logout(ctx, actor); err != nil {
		t.Fatalf("Logout: %v", err)
	}
	if _, err := e.svc.Authenticate(ctx, first.ID); !errors.Is(err, ErrUnauthenticated) {
		t.Errorf("the old session after Logout: %v, want ErrUnauthenticated", err)
	}
	if _, err := e.svc.Authenticate(ctx, second.ID); err != nil {
		t.Errorf("the other session was ended too: %v", err)
	}
	if err := e.svc.Logout(ctx, actor); err != nil {
		t.Errorf("signing out twice: %v, want nil", err)
	}
}

func TestLogout_AnonymousIsRefused(t *testing.T) {
	e := newEnv(t)
	if err := e.svc.Logout(context.Background(), Actor{}); !errors.Is(err, ErrUnauthenticated) {
		t.Errorf("Logout with no actor: %v, want ErrUnauthenticated", err)
	}
}
