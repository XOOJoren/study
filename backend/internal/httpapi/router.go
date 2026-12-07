// Package httpapi is the API layer: JSON in and out, and the mapping of results
// to status codes (design memo, section 5). It holds no business rules and no SQL.
package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/service"
)

// Pinger is the one thing the health check needs from the data layer. Taking an
// interface instead of *store.DB lets the tests use a fake database.
type Pinger interface {
	Ping(ctx context.Context) error
}

// App is what the routes need from the application layer. *service.Service satisfies it.
type App interface {
	Login(ctx context.Context, email, password string) (model.Session, error)
	Logout(ctx context.Context, actor service.Actor) error
	Authenticate(ctx context.Context, sessionID string) (service.Actor, error)
	ListMembers(ctx context.Context, actor service.Actor, deleted bool) ([]model.Member, error)
	CreateMember(ctx context.Context, actor service.Actor, in service.CreateInput) (model.Member, error)
	UpdateMember(ctx context.Context, actor service.Actor, id int64, in service.UpdateInput) (model.Member, error)
	DeleteMember(ctx context.Context, actor service.Actor, id int64) error
	RestoreMember(ctx context.Context, actor service.Actor, id int64) (model.Member, error)
	PermanentlyDeleteMember(ctx context.Context, actor service.Actor, id int64) error

	//Attendance CheckIn Only
	CheckIn(ctx context.Context, actor service.Actor) (model.Attendance, error)
	ListAttendance(ctx context.Context, actor service.Actor) ([]model.Attendance, error)
}

// NewRouter returns the handler for every /api route. With a nil app only the health check is
// registered, which is all the health-check tests need.
func NewRouter(db Pinger, app App) http.Handler {
	return newRouter(db, app, time.Now)
}

// newRouter is NewRouter with the clock the sign-in rate limit uses, so a test can move time.
func newRouter(db Pinger, app App, now func() time.Time) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", health(db))

	if app != nil {
		a := &api{app: app, limits: newFailureLimiter(now)}
		// Sign in needs no session (there is none yet) and no CSRF token (there is none to send);
		// it asks for JSON instead, which a page on another site cannot send without CORS.
		mux.HandleFunc("POST /api/login", a.login)
		// Sign out ends a session, so it needs one, and the CSRF token that proves the request
		// came from this app's own page (S5).
		mux.HandleFunc("POST /api/logout", a.authenticated(a.csrf(a.logout)))
		// The order of the wrappers is the order of the checks: signed in (401), then Admin (403),
		// then the CSRF token for anything that changes data (403). The service checks the role
		// again, so the gate is defence in depth, not the only check (memo section 6).
		mux.HandleFunc("GET /api/me", a.authenticated(a.me))
		mux.HandleFunc("GET /api/members", a.authenticated(a.admin(a.listMembers)))
		mux.HandleFunc("POST /api/members", a.authenticated(a.admin(a.csrf(a.createMember))))
		mux.HandleFunc("PATCH /api/members/{id}", a.authenticated(a.admin(a.csrf(a.updateMember))))
		mux.HandleFunc("DELETE /api/members/{id}", a.authenticated(a.admin(a.csrf(a.deleteMember))))
		mux.HandleFunc("POST /api/members/{id}/restore", a.authenticated(a.admin(a.csrf(a.restoreMember))))
		mux.HandleFunc("DELETE /api/members/{id}/permanent", a.authenticated(a.admin(a.csrf(a.permanentlyDeleteMember))))
		mux.HandleFunc("POST /api/attendance/check-in", a.authenticated(a.csrf(a.checkIn)))
		mux.HandleFunc("GET /api/attendance", a.authenticated(a.admin(a.listAttendance)))

	}
	return securityHeaders(mux)
}

// securityHeaders sets the headers every API reply carries (design memo section 7, abuse case
// S11). The API only ever answers with JSON, so the policy is the strictest there is: nothing
// may be loaded from a reply, it may not be sniffed as something else, and it may not be framed.
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
