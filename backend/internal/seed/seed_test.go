package seed

import (
	"context"
	"strings"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/service"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/store"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/testutil"
	"golang.org/x/crypto/bcrypt"
)

// The seed command makes the first Admin and Member (issue #16, "one documented command"). These
// tests run it against the TEST database with mock emails, and remove what it creates.

type seedEnv struct {
	t        *testing.T
	f        *testutil.Fixture
	db       *store.DB
	svc      *service.Service
	accounts []Account
}

func newSeedEnv(t *testing.T) *seedEnv {
	t.Helper()
	f := testutil.New(t)
	db, err := store.Open(context.Background(), f.URL())
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(db.Close)
	accounts := []Account{
		{Email: f.Email("seed admin"), DisplayName: "Seed Admin", Role: model.RoleAdmin},
		{Email: f.Email("seed member"), DisplayName: "Seed Member", Role: model.RoleMember},
	}
	for _, a := range accounts {
		f.ForgetEmail(t, a.Email)
	}
	return &seedEnv{t: t, f: f, db: db, svc: service.New(db).WithPasswordCost(bcrypt.MinCost), accounts: accounts}
}

func (e *seedEnv) run(given func(Account) string) []Result {
	e.t.Helper()
	res, err := Run(context.Background(), e.db, e.svc, e.accounts, given)
	if err != nil {
		e.t.Fatalf("Run: %v", err)
	}
	return res
}

func (e *seedEnv) hash(email string) string {
	e.t.Helper()
	u, err := e.db.ActiveUserByEmail(context.Background(), email)
	if err != nil {
		e.t.Fatalf("read %s: %v", email, err)
	}
	return u.PasswordHash
}

// One run creates one Admin and one Member, each with a generated password that works, and the
// database holds only the bcrypt hash.
func TestRun_CreatesAdminAndMemberWithGeneratedPasswords(t *testing.T) {
	e := newSeedEnv(t)
	res := e.run(nil)

	if len(res) != 2 || !res[0].Created || !res[1].Created || res[0].Role != model.RoleAdmin || res[1].Role != model.RoleMember {
		t.Fatalf("results: %+v", res)
	}
	if res[0].Password == "" || res[0].Password == res[1].Password || len(res[0].Password) != 20 || len(res[1].Password) != 20 {
		t.Errorf("generated passwords must be two different 20-character values")
	}
	for _, r := range res {
		hash := e.hash(r.Email)
		if !strings.HasPrefix(hash, "$2") || strings.Contains(hash, r.Password) {
			t.Errorf("%s: stored value %q is not a bcrypt hash", r.Email, hash)
		}
		if bcrypt.CompareHashAndPassword([]byte(hash), []byte(r.Password)) != nil {
			t.Errorf("%s: the shown password does not match the stored hash", r.Email)
		}
		// And the account really signs in through the service.
		if _, err := e.svc.Login(context.Background(), r.Email, r.Password); err != nil {
			t.Errorf("%s cannot sign in with the printed password: %v", r.Email, err)
		}
	}
}

// Running it again creates nothing, changes nothing (the password too) and shows no password.
func TestRun_IsIdempotentAndNeverOverwrites(t *testing.T) {
	e := newSeedEnv(t)
	first := e.run(nil)
	hashes := []string{e.hash(first[0].Email), e.hash(first[1].Email)}

	second := e.run(func(Account) string { return "a-different-password-123" })
	for i, r := range second {
		if r.Created || r.Password != "" {
			t.Errorf("second run, %s: Created %v, Password %q", r.Email, r.Created, r.Password)
		}
		if e.hash(r.Email) != hashes[i] {
			t.Errorf("second run changed the password of %s", r.Email)
		}
	}
	if _, err := e.svc.Login(context.Background(), first[0].Email, first[0].Password); err != nil {
		t.Errorf("the first password stopped working: %v", err)
	}
}

// A password from the environment is used as given and is not returned (the caller has it).
func TestRun_UsesAGivenPassword(t *testing.T) {
	e := newSeedEnv(t)
	given := "an-environment-password-1"
	res := e.run(func(Account) string { return given })
	for _, r := range res {
		if !r.Created || r.Password != "" {
			t.Errorf("%s: Created %v, Password %q (must be empty for a given password)", r.Email, r.Created, r.Password)
		}
		if _, err := e.svc.Login(context.Background(), r.Email, given); err != nil {
			t.Errorf("%s cannot sign in with the given password: %v", r.Email, err)
		}
	}
	if e.hash(res[0].Email) == e.hash(res[1].Email) {
		t.Error("the same password must still get a different salted hash per account")
	}
}

// A weak or unusable given password is refused before anything is created.
func TestRun_RejectsWeakGivenPasswords(t *testing.T) {
	for name, pw := range map[string]string{
		"too short": "short", "eleven bytes": strings.Repeat("a", 11), "too long for bcrypt": strings.Repeat("a", 73), "invalid UTF-8": "\xff\xfe" + strings.Repeat("a", 12),
	} {
		e := newSeedEnv(t)
		if _, err := Run(context.Background(), e.db, e.svc, e.accounts, func(Account) string { return pw }); err == nil {
			t.Errorf("%s: the password was accepted", name)
		}
		if _, err := e.db.ActiveUserByEmail(context.Background(), e.accounts[0].Email); err == nil {
			t.Errorf("%s: an account was created anyway", name)
		}
	}
	// The limits themselves are fine.
	e := newSeedEnv(t)
	e.run(func(Account) string { return strings.Repeat("a", 12) })
	e2 := newSeedEnv(t)
	e2.run(func(Account) string { return strings.Repeat("a", 72) })
}

// An account that exists in another letter case counts as existing (R3), so a seeded address is
// never duplicated or overwritten.
func TestRun_ExistingEmailInAnotherCaseIsLeftAlone(t *testing.T) {
	e := newSeedEnv(t)
	hash, _ := e.svc.HashPassword("some-existing-password")
	if _, _, err := e.db.CreateUser(context.Background(), strings.ToUpper(e.accounts[0].Email), "Someone Else", hash, model.RoleMember); err != nil {
		t.Fatal(err)
	}
	res := e.run(nil)
	if res[0].Created {
		t.Error("an account whose email only differs in case was created again")
	}
	if !res[1].Created {
		t.Error("the other account should still be created")
	}
}

// The default accounts the README signs in with: one Admin, one Member, reserved example domain.
func TestWithAdmin(t *testing.T) {
	got, err := WithAdmin(Defaults, "real.person@primemanpower.jp", "Real Person")
	if err != nil {
		t.Fatal(err)
	}
	for i, a := range got {
		switch a.Role {
		case model.RoleAdmin:
			if a.Email != "real.person@primemanpower.jp" || a.DisplayName != "Real Person" {
				t.Errorf("admin = %+v", a)
			}
		default:
			if a != Defaults[i] {
				t.Errorf("the Member changed: %+v", a)
			}
		}
	}
	if Defaults[0].Email != "aiko.tanaka@primemanpower.jp" {
		t.Error("WithAdmin changed the Defaults")
	}
	kept, _ := WithAdmin(Defaults, "a@primemanpower.jp", "")
	if kept[0].DisplayName != Defaults[0].DisplayName {
		t.Error("an empty name must keep the default display name")
	}
	for _, bad := range []string{"", "no-at-sign", strings.Repeat("a", 251) + "@primemanpower.jp"} {
		if _, err := WithAdmin(Defaults, bad, ""); err == nil {
			t.Errorf("%q was accepted", bad)
		}
	}
	// Any domain is allowed for the Admin, not only primemanpower.jp.
	for _, ok := range []string{"someone@example.com", "x@gmail.com", "a@university.ac.jp"} {
		got, err := WithAdmin(Defaults, ok, "")
		if err != nil || got[0].Email != ok {
			t.Errorf("%q: got %+v, %v, want it accepted as the Admin", ok, got, err)
		}
	}
}

func TestDefaults(t *testing.T) {
	var admins, members int
	seen := map[string]bool{}
	for _, a := range Defaults {
		if !strings.Contains(a.Email, "@") || seen[strings.ToLower(a.Email)] || a.DisplayName == "" {
			t.Errorf("bad default account %+v", a)
		}
		seen[strings.ToLower(a.Email)] = true
		switch a.Role {
		case model.RoleAdmin:
			admins++
		case model.RoleMember:
			members++
		}
	}
	if admins != 1 || members != 1 {
		t.Errorf("Defaults has %d Admins and %d Members, want 1 and 1", admins, members)
	}
}

// generate uses only the 62-character alphabet and does not repeat.
func TestGenerate(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 200; i++ {
		p, err := generate()
		if err != nil || len(p) != generatedLength || seen[p] {
			t.Fatalf("generate: %q, %v (length %d, repeated %v)", p, err, len(p), seen[p])
		}
		seen[p] = true
		for _, c := range p {
			if !strings.ContainsRune(alphabet, c) {
				t.Fatalf("%q has %q outside the alphabet", p, c)
			}
		}
	}
}
