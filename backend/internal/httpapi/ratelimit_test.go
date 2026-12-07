package httpapi

import (
	"fmt"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
)

// Abuse case S14: guessing passwords is slowed down. The tests move a fake clock instead of waiting.

type fakeClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *fakeClock) now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.t
}

func (c *fakeClock) advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.t = c.t.Add(d)
}

// limitedEnv is an apiEnv whose router uses a fake clock.
func limitedEnv(t *testing.T) (*apiEnv, *fakeClock) {
	t.Helper()
	e := newAPIEnv(t)
	clock := &fakeClock{t: time.Date(2026, 10, 12, 9, 0, 0, 0, time.UTC)}
	e.router = newRouter(e.db, e.svc, clock.now)
	return e, clock
}

// wrong sends sign-ins with a wrong password for the email, n times, and checks each is a plain 401.
func (e *apiEnv) wrong(email string, n int) {
	e.t.Helper()
	for i := range n {
		if rec := e.postLogin(credentials(email, "not-the-password"), nil); rec.Code != 401 {
			e.t.Fatalf("wrong password %d for %s: status %d, want 401", i+1, email, rec.Code)
		}
	}
}

// After 5 wrong passwords the email is paused: even the right password gets 429 with Retry-After,
// and no session is created.
func TestLoginRateLimit_PausesAnEmailAfterFiveFailures(t *testing.T) {
	e, _ := limitedEnv(t)
	email, id := e.signInUser("Rate Email", model.RoleMember)

	e.wrong(email, maxFailuresPerEmail)

	rec := e.postLogin(credentials(email, mockPassword), nil)
	status(t, rec, 429)
	if got := rec.Header().Get("Retry-After"); got != "900" {
		t.Errorf("Retry-After = %q, want 900 (15 minutes)", got)
	}
	if rec.Header().Get("Set-Cookie") != "" || e.f.SessionCount(t, id) != 0 {
		t.Error("a paused sign-in must not start a session")
	}
	if strings.Contains(rec.Body.String(), email) {
		t.Error("the 429 body must not echo the email")
	}
}

// Four failures are still allowed, and the fifth attempt, if right, signs in.
func TestLoginRateLimit_FourFailuresThenTheRightPasswordWorks(t *testing.T) {
	e, _ := limitedEnv(t)
	email, _ := e.signInUser("Rate Four", model.RoleMember)

	e.wrong(email, maxFailuresPerEmail-1)
	status(t, e.postLogin(credentials(email, mockPassword), nil), 200)
}

// A success clears the count, so a person who mistypes now and then is never locked out.
func TestLoginRateLimit_SuccessClearsTheCount(t *testing.T) {
	e, _ := limitedEnv(t)
	email, _ := e.signInUser("Rate Clear", model.RoleMember)

	for range 3 {
		e.wrong(email, maxFailuresPerEmail-1)
		status(t, e.postLogin(credentials(email, mockPassword), nil), 200)
	}
}

// The pause ends when the window does, exactly 15 minutes after the first failure.
func TestLoginRateLimit_EndsAfterTheWindow(t *testing.T) {
	e, clock := limitedEnv(t)
	email, _ := e.signInUser("Rate Window", model.RoleMember)

	e.wrong(email, maxFailuresPerEmail)
	clock.advance(failureWindow - time.Second)
	rec := e.postLogin(credentials(email, mockPassword), nil)
	status(t, rec, 429)
	if got := rec.Header().Get("Retry-After"); got != "1" {
		t.Errorf("Retry-After one second before the end = %q, want 1", got)
	}

	clock.advance(time.Second)
	status(t, e.postLogin(credentials(email, mockPassword), nil), 200)
}

// Capital letters do not make a new email: the lookup ignores case, so the count does too.
func TestLoginRateLimit_EmailCaseDoesNotResetTheCount(t *testing.T) {
	e, _ := limitedEnv(t)
	email, _ := e.signInUser("Rate Case", model.RoleMember)

	for i := range maxFailuresPerEmail {
		variant := email
		if i%2 == 1 {
			variant = strings.ToUpper(email)
		}
		e.wrong(variant, 1)
	}
	status(t, e.postLogin(credentials(strings.ToUpper(email), mockPassword), nil), 429)
}

// An unknown email is paused the same way, with the same 429, so the limit does not reveal which
// emails have an account (S6).
func TestLoginRateLimit_UnknownEmailIsPausedTheSame(t *testing.T) {
	e, _ := limitedEnv(t)
	known, _ := e.signInUser("Rate Known", model.RoleMember)

	e.wrong(known, maxFailuresPerEmail)
	e.wrong("nobody@example.com", maxFailuresPerEmail)

	a := e.postLogin(credentials(known, mockPassword), nil)
	b := e.postLogin(credentials("nobody@example.com", mockPassword), nil)
	status(t, a, 429)
	status(t, b, 429)
	if a.Body.String() != b.Body.String() || a.Header().Get("Retry-After") != b.Header().Get("Retry-After") {
		t.Errorf("a known and an unknown email were paused differently: %q vs %q", a.Body.String(), b.Body.String())
	}
}

// One paused email does not stop other people from signing in.
func TestLoginRateLimit_OtherEmailsAreNotAffected(t *testing.T) {
	e, _ := limitedEnv(t)
	victim, _ := e.signInUser("Rate Victim", model.RoleMember)
	other, _ := e.signInUser("Rate Other", model.RoleMember)

	e.wrong(victim, maxFailuresPerEmail)
	status(t, e.postLogin(credentials(other, mockPassword), nil), 200)
}

// One address guessing across many emails is paused too, and a forged X-Forwarded-For does not
// give it a fresh count.
func TestLoginRateLimit_PausesAnAddressAcrossEmails(t *testing.T) {
	e, _ := limitedEnv(t)
	good, _ := e.signInUser("Rate Address", model.RoleMember)

	for i := range maxFailuresPerIP {
		e.wrong(fmt.Sprintf("guess%d@example.com", i), 1)
	}
	status(t, e.postLogin(credentials(good, mockPassword), nil), 429)
	status(t, e.postLogin(credentials(good, mockPassword), map[string]string{"X-Forwarded-For": "203.0.113.9"}), 429)

	// A different connection is counted on its own.
	r := httptest.NewRequest("POST", "/api/login", strings.NewReader(credentials(good, mockPassword)))
	r.Header.Set("Content-Type", "application/json")
	r.RemoteAddr = "198.51.100.7:5555"
	rec := httptest.NewRecorder()
	e.router.ServeHTTP(rec, r)
	status(t, rec, 200)
}

// Requests refused as malformed (wrong type, bad body) are not password guesses and do not count.
func TestLoginRateLimit_MalformedRequestsDoNotCount(t *testing.T) {
	e, _ := limitedEnv(t)
	email, _ := e.signInUser("Rate Malformed", model.RoleMember)

	for range maxFailuresPerEmail + maxFailuresPerIP {
		status(t, e.postLogin(`{"email":`, nil), 400)
	}
	status(t, e.postLogin(credentials(email, mockPassword), nil), 200)
}

// The limiter's memory is bounded: past maxTrackedKeys, new keys are not tracked, and keys whose
// window has ended are dropped to make room.
func TestFailureLimiter_MemoryIsBounded(t *testing.T) {
	clock := &fakeClock{t: time.Date(2026, 10, 12, 9, 0, 0, 0, time.UTC)}
	l := newFailureLimiter(clock.now)
	add := func(key string) {
		l.mu.Lock()
		defer l.mu.Unlock()
		l.add(key, clock.now())
	}
	for i := range maxTrackedKeys + 500 {
		add(fmt.Sprintf("email:%d", i))
	}
	if len(l.entries) != maxTrackedKeys {
		t.Fatalf("tracked %d keys, want %d", len(l.entries), maxTrackedKeys)
	}

	clock.advance(failureWindow)
	add("email:fresh")
	if len(l.entries) != 1 {
		t.Errorf("after the windows ended, %d keys are tracked, want 1 (the new one)", len(l.entries))
	}
}

// parallel sends one sign-in per body at the same moment and returns the status codes, counted.
func (e *apiEnv) parallel(bodies []string) map[int]int {
	e.t.Helper()
	codes := make([]int, len(bodies))
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i, body := range bodies {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			codes[i] = e.postLogin(body, nil).Code
		}()
	}
	close(start)
	wg.Wait()
	counted := map[int]int{}
	for _, c := range codes {
		counted[c]++
	}
	return counted
}

// Wrong passwords for one email sent all at once: at most maxFailuresPerEmail reach the password
// check, and the rest are paused. When the check and the count were two steps, all 50 got through
// (re-review of PR #34); a script must be held to the same limit as a person typing.
func TestLoginRateLimit_ParallelGuessesForOneEmail(t *testing.T) {
	e, _ := limitedEnv(t)
	email, id := e.signInUser("Rate Parallel", model.RoleMember)

	bodies := make([]string, 50)
	for i := range bodies {
		bodies[i] = credentials(email, "not-the-password")
	}
	got := e.parallel(bodies)
	if got[401] > maxFailuresPerEmail || got[401]+got[429] != len(bodies) {
		t.Fatalf("parallel guesses: %d reached the password check (401), %d paused (429), %d other; want at most %d checked and the rest paused",
			got[401], got[429], len(bodies)-got[401]-got[429], maxFailuresPerEmail)
	}
	status(t, e.postLogin(credentials(email, mockPassword), nil), 429)
	if e.f.SessionCount(t, id) != 0 {
		t.Error("a paused email must not get a session")
	}
}

// Wrong passwords for many emails from one address, all at once: at most maxFailuresPerIP reach
// the password check.
func TestLoginRateLimit_ParallelGuessesFromOneAddress(t *testing.T) {
	e, _ := limitedEnv(t)

	bodies := make([]string, 50)
	for i := range bodies {
		bodies[i] = credentials(fmt.Sprintf("spray%d@example.com", i), "not-the-password")
	}
	got := e.parallel(bodies)
	if got[401] > maxFailuresPerIP || got[401]+got[429] != len(bodies) {
		t.Fatalf("parallel guesses: %d reached the password check (401), %d paused (429), %d other; want at most %d checked and the rest paused",
			got[401], got[429], len(bodies)-got[401]-got[429], maxFailuresPerIP)
	}
}

// Every attempt is counted before the check, so a success must give the address its attempt
// back: many right sign-ins from one address are never paused.
func TestLoginRateLimit_SuccessesDoNotUseUpTheAddress(t *testing.T) {
	e, _ := limitedEnv(t)
	email, _ := e.signInUser("Rate Many Successes", model.RoleMember)

	for i := range maxFailuresPerIP + 5 {
		if rec := e.postLogin(credentials(email, mockPassword), nil); rec.Code != 200 {
			t.Fatalf("right sign-in %d: status %d, want 200", i+1, rec.Code)
		}
	}
}
