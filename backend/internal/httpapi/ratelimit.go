package httpapi

import (
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Sign-in rate limits (design memo, abuse case S14). Every attempt is counted before the password
// is checked; a success then clears the email's count and gives the address its attempt back, so
// only failed sign-ins stay counted and a person who types the right password is never slowed down.
const (
	maxFailuresPerEmail = 5                // wrong passwords for one email before it is paused
	maxFailuresPerIP    = 20               // wrong passwords from one address before it is paused
	failureWindow       = 15 * time.Minute // counted from the first failure, then the count starts again
	maxTrackedKeys      = 10000            // bounds memory: a flood of made-up emails cannot grow the map without end
)

// failureLimiter counts failures per key inside a fixed window. It lives in memory, so a restart
// clears it and several server processes would each count on their own; one process is what this
// app runs.
type failureLimiter struct {
	mu      sync.Mutex
	now     func() time.Time
	entries map[string]failureEntry
}

type failureEntry struct {
	count int
	reset time.Time // when this key's window ends
}

func newFailureLimiter(now func() time.Time) *failureLimiter {
	return &failureLimiter{now: now, entries: make(map[string]failureEntry)}
}

// reserve counts one sign-in attempt for the email and for the address before the password is
// checked. The check and the count happen under one lock: when they were two steps, sign-ins sent
// at the same moment all saw the old count before any failure was recorded, so 50 parallel guesses
// all reached the password check (re-review of PR #34). If either key has used up its attempts,
// nothing is counted and reserve reports how long until it may try again.
func (l *failureLimiter) reserve(emailKey, ipKey string) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	for _, k := range []struct {
		key   string
		limit int
	}{{emailKey, maxFailuresPerEmail}, {ipKey, maxFailuresPerIP}} {
		if e, ok := l.entries[k.key]; ok && now.Before(e.reset) && e.count >= k.limit {
			return true, e.reset.Sub(now)
		}
	}
	l.add(emailKey, now)
	l.add(ipKey, now)
	return false, 0
}

// release gives back one attempt that reserve counted but that was not a wrong password.
func (l *failureLimiter) release(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	e, ok := l.entries[key]
	if ok && l.now().Before(e.reset) && e.count > 0 {
		e.count--
		l.entries[key] = e
	}
}

// add counts one attempt for the key. The caller holds l.mu.
func (l *failureLimiter) add(key string, now time.Time) {
	e, ok := l.entries[key]
	if !ok || !now.Before(e.reset) {
		if len(l.entries) >= maxTrackedKeys {
			// Drop the windows that have ended. If none had, the map stays full and a new key is
			// simply not tracked, which is safer than letting memory grow.
			for k, old := range l.entries {
				if !now.Before(old.reset) {
					delete(l.entries, k)
				}
			}
			if len(l.entries) >= maxTrackedKeys {
				return
			}
		}
		e = failureEntry{reset: now.Add(failureWindow)}
	}
	e.count++
	l.entries[key] = e
}

func (l *failureLimiter) clear(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.entries, key)
}

// loginKeys are the two things a sign-in is counted against. The email is lower-cased like the
// lookup, so Ada@x.com and ada@x.com share one count. The address is the connection's own: a
// forwarded-for header can be written by the client, so it is not trusted here.
func loginKeys(r *http.Request, email string) (emailKey, ipKey string) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	return "email:" + strings.ToLower(strings.TrimSpace(email)), "ip:" + host
}

// tooManyAttempts writes the 429 with a Retry-After in whole seconds, rounded up.
func tooManyAttempts(w http.ResponseWriter, wait time.Duration) {
	secs := max(1, int((wait+time.Second-1)/time.Second))
	w.Header().Set("Retry-After", strconv.Itoa(secs))
	writeJSON(w, http.StatusTooManyRequests, errorBody{Message: "Too many failed sign-in attempts. Try again later."})
}
