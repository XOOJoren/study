// Package seed creates the first accounts. There is no sign-up screen (design memo, section 1),
// so an Admin and a Member are made by a command, and their passwords are never in the repo:
// they come from the environment, or are generated and shown once.
package seed

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/service"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/store"
)

// Account is one account to create. It has no password: that is supplied when Run is called.
type Account struct {
	Email       string
	DisplayName string
	Role        model.Role
}

// Defaults are the two accounts the README signs in with. They are placeholder names; any email
// address is allowed, so set SEED_ADMIN_EMAIL to make the Admin a real person instead.
var Defaults = []Account{
	{Email: "aiko.tanaka@primemanpower.jp", DisplayName: "Aiko Tanaka", Role: model.RoleAdmin},
	{Email: "ben.reyes@primemanpower.jp", DisplayName: "Ben Reyes", Role: model.RoleMember},
}

// WithAdmin returns a copy of accounts in which the Admin has the given email, and the given
// display name if it is not empty. It lets the first Admin be a real person without that address
// being written into the repo. The input is not changed.
func WithAdmin(accounts []Account, email, displayName string) ([]Account, error) {
	if email == "" || len(email) > 254 || !strings.Contains(email, "@") {
		return nil, fmt.Errorf("%q is not an email address", email)
	}
	out := make([]Account, len(accounts))
	copy(out, accounts)
	for i := range out {
		if out[i].Role == model.RoleAdmin {
			out[i].Email = email
			if displayName != "" {
				out[i].DisplayName = displayName
			}
		}
	}
	return out, nil
}

// Result says what happened to one account.
type Result struct {
	Account
	// Created is false when an active account with that email already existed; it is left exactly
	// as it was, password included.
	Created bool
	// Password is set only for an account that was just created with a generated password: it
	// is the one chance to see it, because only its bcrypt hash is stored.
	Password string
}

const (
	minPasswordLength = 12
	maxPasswordBytes  = 72 // bcrypt reads at most this many bytes
	generatedLength   = 20
)

// Run creates each account that does not exist yet. `given` returns the password to use for an
// account, or "" to have one generated. Running it twice creates nothing the second time.
func Run(ctx context.Context, db *store.DB, svc *service.Service, accounts []Account, given func(Account) string) ([]Result, error) {
	results := make([]Result, 0, len(accounts))
	for _, a := range accounts {
		if _, err := db.ActiveUserByEmail(ctx, a.Email); err == nil {
			results = append(results, Result{Account: a})
			continue
		} else if !errors.Is(err, store.ErrNotFound) {
			return results, err
		}

		password, generated := "", false
		if given != nil {
			password = given(a)
		}
		if password == "" {
			var err error
			if password, err = generate(); err != nil {
				return results, err
			}
			generated = true
		} else if err := checkPassword(a, password); err != nil {
			return results, err
		}

		hash, err := svc.HashPassword(password)
		if err != nil {
			return results, err
		}
		_, created, err := db.CreateUser(ctx, a.Email, a.DisplayName, hash, a.Role)
		if err != nil {
			return results, err
		}
		r := Result{Account: a, Created: created}
		if created && generated {
			r.Password = password
		}
		results = append(results, r)
	}
	return results, nil
}

func checkPassword(a Account, password string) error {
	if !utf8.ValidString(password) || len(password) < minPasswordLength || len(password) > maxPasswordBytes {
		return fmt.Errorf("the password for %s must be %d to %d bytes", a.Email, minPasswordLength, maxPasswordBytes)
	}
	return nil
}

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"

// generate makes a random password of letters and digits from crypto/rand. Bytes that would
// make some characters likelier than others (248 and above) are thrown away, so each of the 62
// characters is equally likely: about 119 bits for 20 characters.
func generate() (string, error) {
	out := make([]byte, 0, generatedLength)
	buf := make([]byte, 64)
	for len(out) < generatedLength {
		if _, err := rand.Read(buf); err != nil {
			return "", err
		}
		for _, b := range buf {
			if b < 248 && len(out) < generatedLength {
				out = append(out, alphabet[int(b)%len(alphabet)])
			}
		}
	}
	return string(out), nil
}
