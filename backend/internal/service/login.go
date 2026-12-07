package service

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"log"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"golang.org/x/crypto/bcrypt"
)

// SessionLength is how long a session lasts, counted from sign-in and never extended
// (design memo rule R2: absolute, 9 hours, the 09:00-18:00 workday including the break).
const SessionLength = 9 * time.Hour

// DefaultPasswordCost is the bcrypt cost factor: each step up doubles the work of one password
// check. 12 takes a few hundred milliseconds, which a person does not notice and which makes a
// guessing attack slow. Tests use bcrypt.MinCost so they do not wait.
const DefaultPasswordCost = 12

// ErrInvalidCredentials is the one answer for a wrong password, an unknown email and a deleted
// member, so the response cannot be used to find out which emails have an account (UC1, S6).
var ErrInvalidCredentials = errors.New("email or password is incorrect")

const (
	maxEmailBytes    = 254
	maxPasswordBytes = 72 // bcrypt reads at most 72 bytes of a password
)

// WithPasswordCost returns a copy that hashes and checks passwords at the given bcrypt cost.
func (s *Service) WithPasswordCost(cost int) *Service {
	c := *s
	c.cost = cost
	c.dummyHash = mustDummyHash(cost)
	return &c
}

// HashPassword makes the bcrypt hash that is stored in users.password_hash. The salt is random
// and part of the hash, so the same password gives a different hash each time.
func (s *Service) HashPassword(password string) (string, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), s.cost)
	return string(hash), err
}

// mustDummyHash is the hash a sign-in for an unknown email is checked against, so that case
// takes as long as a real one (see Login).
func mustDummyHash(cost int) []byte {
	hash, err := bcrypt.GenerateFromPassword([]byte(randomToken()), cost)
	if err != nil {
		panic(err) // only an invalid cost makes this fail, and that is a programming error
	}
	return hash
}

// defaultDummyHash makes the dummy hash at the default cost once per process: it costs a few
// hundred milliseconds, and every Service (there is one in the server, many in tests) shares it.
var defaultDummyHash = sync.OnceValue(func() []byte { return mustDummyHash(DefaultPasswordCost) })

// randomToken is 32 random bytes from crypto/rand, base64url without padding: 43 characters,
// 256 bits, which cannot be guessed. Session ids and CSRF tokens are made this way.
func randomToken() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err) // the operating system's random source failing is not something to carry on from
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// Login is UC1. It checks the email and password and, if they are right, starts a session that
// ends SessionLength from now.
//
// Every way of failing returns ErrInvalidCredentials, and every way of failing does one bcrypt
// check, against the user's hash if there is one and against a dummy hash if not. So neither the
// answer nor the time it takes shows whether the email has an account.
func (s *Service) Login(ctx context.Context, email, password string) (model.Session, error) {
	// A NUL byte cannot be stored in a Postgres text value, so a query with one is an error rather
	// than "not found". Such an email cannot belong to anyone: it is refused here like any other.
	usable := email != "" && len(email) <= maxEmailBytes && utf8.ValidString(email) && !strings.ContainsRune(email, 0) &&
		password != "" && len(password) <= maxPasswordBytes

	hash := s.dummyHash
	var user model.UserWithHash
	found := false
	if usable {
		u, err := s.db.ActiveUserByEmail(ctx, email)
		switch {
		case err == nil:
			user, found = u, true
			hash = []byte(u.PasswordHash)
		case !errors.Is(err, errNotFound):
			return model.Session{}, err
		}
	}

	err := bcrypt.CompareHashAndPassword(hash, []byte(password))
	if err != nil || !found || !usable {
		if err != nil && !errors.Is(err, bcrypt.ErrMismatchedHashAndPassword) && found {
			// The stored hash could not be read: a data problem, logged without the hash.
			log.Printf("login: the stored password hash of user %d could not be read", user.ID)
		}
		return model.Session{}, ErrInvalidCredentials
	}

	now := s.now()
	session := model.Session{ID: randomToken(), CSRFToken: randomToken(), CreatedAt: now, ExpiresAt: now.Add(SessionLength)}
	if err := s.db.CreateSession(ctx, session, user.ID); err != nil {
		return model.Session{}, err
	}
	return session, nil
}

// Logout is UC2: it ends the session the request came in on, on the server. A copy of the
// cookie that was kept or stolen is useless from then on. Other sessions of the same user are
// not touched: signing out of one browser does not sign out another.
func (s *Service) Logout(ctx context.Context, actor Actor) error {
	if actor.Anonymous() || actor.SessionID == "" {
		return ErrUnauthenticated
	}
	return s.db.DeleteSession(ctx, actor.SessionID)
}
