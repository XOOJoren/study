// Package model holds the types that travel between the layers: what the data layer
// returns, what the application layer decides on, and what the API layer sends as JSON
// (design memo, section 5). It contains no logic about who may do what.
package model

import "time"

// Role is what a user may do. It lives in users.role and is read from the database on
// every request (rule R4), never taken from the browser.
type Role string

const (
	RoleMember Role = "member"
	RoleAdmin  Role = "admin"
)

// Valid reports whether r is one of the two roles the database accepts.
func (r Role) Valid() bool { return r == RoleMember || r == RoleAdmin }

// Member is one user as the member list and the edit endpoints show them. It never holds
// the password hash (memo abuse case S10).
type Member struct {
	ID          int64      `json:"id"`
	Email       string     `json:"email"`
	DisplayName string     `json:"displayName"`
	Role        Role       `json:"role"`
	UpdatedAt   time.Time  `json:"updatedAt"`
	DeletedAt   *time.Time `json:"deletedAt"` // null for an active member
}

// Me is the reply of GET /api/me: the signed-in user plus what the browser needs to act
// as them (issue #7 contract).
type Me struct {
	ID               int64     `json:"id"`
	Email            string    `json:"email"`
	DisplayName      string    `json:"displayName"`
	Role             Role      `json:"role"`
	CreatedAt        time.Time `json:"createdAt"`
	CSRFToken        string    `json:"csrfToken"`
	SessionExpiresAt time.Time `json:"sessionExpiresAt"`
	// SessionID is the id in the session cookie. It is never sent to the browser as JSON: the
	// cookie is HttpOnly so that no script can read it, and putting it in a reply would undo that.
	SessionID string `json:"-"`
}

// Session is a session as the sign-in creates it: what the API puts in the cookie (ID) and
// what the browser is told to send back on every change (CSRFToken).
type Session struct {
	ID        string
	CSRFToken string
	CreatedAt time.Time
	ExpiresAt time.Time
}

// UserWithHash is a user as the sign-in will need them. It stays inside the Go code: it has
// no JSON tags on purpose, so it cannot be sent to a client by accident.
type UserWithHash struct {
	Member
	PasswordHash string
}

type Attendance struct {
	ID          int64      `json:"id"`
	DisplayName string     `json:"displayName"`
	CheckInAt   time.Time  `json:"checkInAt"`
	CheckOutAt  *time.Time `json:"checkOutAt"`

	// UserID      int64     `json:"userid"` not used now
}
