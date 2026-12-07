package httpapi

import (
	"crypto/subtle"
	"errors"
	"log"
	"net/http"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/service"
)

// SessionCookie is the name of the cookie that holds the session id. The sign-in (a later
// issue) sets it HttpOnly and SameSite=Lax; here it is only read.
const SessionCookie = "session"

// csrfHeader carries the token that GET /api/me returned, on every request that changes data (S5).
const csrfHeader = "X-CSRF-Token"

type api struct {
	app    App
	limits *failureLimiter // failed sign-ins per email and per address (S14)
}

type actorHandler func(w http.ResponseWriter, r *http.Request, actor service.Actor)

// authenticated turns the session cookie into the actor. A missing, unknown, expired or forged
// cookie, and a deleted user's cookie, all get the same 401.
func (a *api) authenticated(next actorHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store") // nothing here may be kept by a cache
		cookie, err := r.Cookie(SessionCookie)
		if err != nil {
			fail(w, r, service.ErrUnauthenticated)
			return
		}
		actor, err := a.app.Authenticate(r.Context(), cookie.Value)
		if err != nil {
			fail(w, r, err)
			return
		}
		next(w, r, actor)
	}
}

// admin refuses anyone who is not an Admin before the handler runs. It is the early gate; the
// service checks again.
func (a *api) admin(next actorHandler) actorHandler {
	return func(w http.ResponseWriter, r *http.Request, actor service.Actor) {
		if actor.Role != model.RoleAdmin {
			fail(w, r, service.ErrForbidden)
			return
		}
		next(w, r, actor)
	}
}

// csrf requires the header to match the session's token. Compared in constant time.
func (a *api) csrf(next actorHandler) actorHandler {
	return func(w http.ResponseWriter, r *http.Request, actor service.Actor) {
		got := r.Header.Get(csrfHeader)
		if got == "" || actor.CSRFToken == "" || subtle.ConstantTimeCompare([]byte(got), []byte(actor.CSRFToken)) != 1 {
			fail(w, r, service.ErrForbidden)
			return
		}
		next(w, r, actor)
	}
}

// errorBody is every error reply. The message is written here for the person using the
// screen; it never holds SQL, driver text or a status code (S13).
type errorBody struct {
	Message string `json:"message"`
	Field   string `json:"field,omitempty"`
}

func badRequest(w http.ResponseWriter, message string) {
	writeJSON(w, http.StatusBadRequest, errorBody{Message: message})
}

// fail maps a service error to its status. Anything unexpected is logged here, with the
// detail, and answered with a generic 500.
func fail(w http.ResponseWriter, r *http.Request, err error) {
	var invalid *service.ValidationError
	switch {
	case errors.As(err, &invalid):
		writeJSON(w, http.StatusBadRequest, errorBody{Message: invalid.Message, Field: invalid.Field})
	case errors.Is(err, service.ErrInvalidCredentials):
		// The same status and the same words for a wrong password, an unknown email and a deleted
		// member: nothing in the reply says which one it was (UC1).
		writeJSON(w, http.StatusUnauthorized, errorBody{Message: "Email or password is incorrect."})
	case errors.Is(err, service.ErrUnauthenticated):
		writeJSON(w, http.StatusUnauthorized, errorBody{Message: "You are not signed in."})
	case errors.Is(err, service.ErrForbidden):
		writeJSON(w, http.StatusForbidden, errorBody{Message: "You are not allowed to do that."})
	case errors.Is(err, service.ErrNotFound):
		writeJSON(w, http.StatusNotFound, errorBody{Message: "That member was not found."})
	case errors.Is(err, service.ErrEmailTaken):
		writeJSON(w, http.StatusConflict, errorBody{Message: "This email is already used by another member.", Field: "email"})
	default:
		log.Printf("%s %s: %v", r.Method, r.URL.Path, err)
		writeJSON(w, http.StatusInternalServerError, errorBody{Message: "Something went wrong. Try again in a moment."})
	}
}
