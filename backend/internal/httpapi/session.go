package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/service"
)

// maxLoginBytes keeps a sign-in body small: an email and a password are a few hundred bytes.
const maxLoginBytes = 4 << 10

// loginBody is the whole set of fields a sign-in may send; any other field is a 400.
type loginBody struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

// login answers POST /api/login (UC1). On success the reply is 200 with an empty object and the
// session cookie; the browser then asks GET /api/me for the user. The password is never logged
// and never echoed, and neither is the hash.
func (a *api) login(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	// JSON only. A form on another site can post urlencoded data to this URL without asking
	// permission, but it cannot send JSON, so a forged sign-in cannot arrive this way.
	if mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mediaType != "application/json" {
		writeJSON(w, http.StatusUnsupportedMediaType, errorBody{Message: "Send the sign-in as JSON."})
		return
	}
	var body loginBody
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxLoginBytes))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&body); err != nil || dec.Decode(&struct{}{}) != io.EOF {
		badRequest(w, "The request body is not valid.")
		return
	}

	// Rate limit (S14): the attempt is counted before any password is checked, so a paused email
	// or address is refused without bcrypt work, and sign-ins sent at the same moment cannot all get
	// through. Only wrong passwords keep their count.
	emailKey, ipKey := loginKeys(r, body.Email)
	if paused, wait := a.limits.reserve(emailKey, ipKey); paused {
		tooManyAttempts(w, wait)
		return
	}

	session, err := a.app.Login(r.Context(), body.Email, body.Password)
	if err != nil {
		if !errors.Is(err, service.ErrInvalidCredentials) {
			// Not a wrong password (the database failed, for example): give both attempts back.
			a.limits.release(emailKey)
			a.limits.release(ipKey)
		}
		fail(w, r, err)
		return
	}
	a.limits.clear(emailKey)
	a.limits.release(ipKey)
	http.SetCookie(w, sessionCookie(session, secureRequest(r)))
	writeJSON(w, http.StatusOK, struct{}{})
}

// logout answers POST /api/logout (UC2). The session ends on the server first; then the browser
// is told to drop the cookie, which is a courtesy, since the old value no longer works anyway.
func (a *api) logout(w http.ResponseWriter, r *http.Request, actor service.Actor) {
	if err := a.app.Logout(r.Context(), actor); err != nil {
		fail(w, r, err)
		return
	}
	http.SetCookie(w, expiredCookie(secureRequest(r)))
	w.WriteHeader(http.StatusNoContent)
}

// sessionCookie is the cookie that carries the session id:
//
//	HttpOnly   no script on the page can read it, so a cross-site scripting bug cannot steal it;
//	SameSite   Lax: the browser does not send it with a request another site starts by POST (the
//	           first layer against CSRF; the X-CSRF-Token check is the second);
//	Secure     only when the request arrived over HTTPS (see secureRequest);
//	Max-Age    the session length, so the browser forgets it when the server would;
//	Path=/     sent with every API request.
func sessionCookie(s model.Session, secure bool) *http.Cookie {
	return &http.Cookie{
		Name:     SessionCookie,
		Value:    s.ID,
		Path:     "/",
		MaxAge:   int(s.ExpiresAt.Sub(s.CreatedAt) / time.Second),
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	}
}

// expiredCookie tells the browser to delete the session cookie.
func expiredCookie(secure bool) *http.Cookie {
	return &http.Cookie{Name: SessionCookie, Value: "", Path: "/", MaxAge: -1, HttpOnly: true, Secure: secure, SameSite: http.SameSiteLaxMode}
}

// secureRequest says whether the request came over HTTPS, directly or through a proxy that
// says so. The Secure flag is set only then: on plain http://localhost a browser refuses to keep
// a Secure cookie (Safari) or treats localhost as an exception (Chrome and Firefox), so setting
// it there would break local development on some browsers and protect nothing, since nobody
// else can see traffic that never leaves the machine. Anywhere the app is served over HTTPS the
// flag is on. A client can only change this flag for its own cookie, so trusting the header
// gives an attacker nothing.
func secureRequest(r *http.Request) bool {
	return r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"
}
