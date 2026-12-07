// Package service is the application layer: the use cases (design memo, section 5), the
// input validation, and the authorization policy. It is the authority on who may do what
// (memo section 6): the HTTP middleware refuses early, but every method here checks again,
// so a handler that forgot its gate still cannot change anything. It knows nothing about
// HTTP and runs no SQL of its own.
package service

import (
	"context"
	"errors"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/store"
)

// Errors the API layer maps to status codes. Anything else is an internal error.
var (
	ErrUnauthenticated = errors.New("not signed in")                  // 401
	ErrForbidden       = errors.New("not allowed")                    // 403
	ErrNotFound        = errors.New("member not found")               // 404
	ErrEmailTaken      = errors.New("email already used by a member") // 409
)

// ValidationError names the field that failed, so the screen can show the message under it.
type ValidationError struct {
	Field   string // displayName, email or role; empty when the request as a whole is invalid
	Message string
}

func (e *ValidationError) Error() string { return "invalid " + e.Field + ": " + e.Message }

// Actor is the signed-in user on whose behalf a use case runs. The zero Actor is anonymous.
type Actor struct{ model.Me }

// Anonymous reports whether there is no signed-in user.
func (a Actor) Anonymous() bool { return a.ID == 0 }

// Service holds the use cases.
type Service struct {
	db        *store.DB
	now       func() time.Time
	cost      int    // bcrypt cost factor
	dummyHash []byte // what a sign-in for an unknown email is checked against
}

// errNotFound is the data layer's "no such row", under a name this package can use without
// importing the store's error everywhere.
var errNotFound = store.ErrNotFound

// New returns the service over a database handle, hashing passwords at DefaultPasswordCost.
func New(db *store.DB) *Service {
	return &Service{db: db, now: time.Now, cost: DefaultPasswordCost, dummyHash: defaultDummyHash()}
}

// WithClock returns a copy that reads time from now, so tests can start and expire a session
// without waiting nine hours.
func (s *Service) WithClock(now func() time.Time) *Service {
	c := *s
	c.now = now
	return &c
}

// maxSessionIDLength stops a huge cookie from becoming a huge query. A real id is 43 characters.
const maxSessionIDLength = 128

// Authenticate turns a session cookie value into the Actor. A missing, unknown, expired or
// forged id, and a session whose user has been deleted, are all ErrUnauthenticated.
func (s *Service) Authenticate(ctx context.Context, sessionID string) (Actor, error) {
	if sessionID == "" || len(sessionID) > maxSessionIDLength {
		return Actor{}, ErrUnauthenticated
	}
	me, err := s.db.SessionUser(ctx, sessionID, s.now())
	if errors.Is(err, store.ErrNotFound) {
		return Actor{}, ErrUnauthenticated
	}
	if err != nil {
		return Actor{}, err
	}
	return Actor{Me: me}, nil
}

// ListMembers is UC4. With deleted set it lists the deleted members instead (UC7, UC8).
func (s *Service) ListMembers(ctx context.Context, actor Actor, deleted bool) ([]model.Member, error) {
	action := ActionListMembers
	if deleted {
		action = ActionListDeletedMembers
	}
	if !Can(actor, action) {
		return nil, ErrForbidden
	}
	return s.db.ListMembers(ctx, deleted)
}

// UpdateInput is a partial edit: a nil field is left as it is.
type UpdateInput struct {
	DisplayName *string
	Email       *string
	Role        *model.Role
}

// UpdateMember is UC5 and UC6. The checks run before anything is written, and the writes run
// in one transaction, so a request that fails any rule changes nothing.
func (s *Service) UpdateMember(ctx context.Context, actor Actor, id int64, in UpdateInput) (model.Member, error) {
	if !Can(actor, ActionEditMember) || (in.Role != nil && !Can(actor, ActionChangeRole)) {
		return model.Member{}, ErrForbidden
	}
	in, err := validate(in)
	if err != nil {
		return model.Member{}, err
	}

	var result model.Member
	err = s.db.InTx(ctx, func(tx *store.Tx) error {
		target, err := s.lockActorAndTarget(ctx, tx, actor, id)
		if err != nil {
			return err
		}
		// R1: an Admin cannot change their own role. Setting the role they already have is not
		// a change, so it is accepted (a choice recorded in PR #13).
		changesRole := in.Role != nil && *in.Role != target.Role
		if changesRole && target.ID == actor.ID {
			return ErrForbidden
		}

		result = target
		if in.DisplayName != nil || in.Email != nil {
			if result, err = tx.UpdateDetails(ctx, id, in.DisplayName, in.Email); err != nil {
				return mapStoreError(err)
			}
		}
		if changesRole {
			if result, err = tx.SetRole(ctx, id, *in.Role); err != nil {
				return mapStoreError(err)
			}
		}
		return nil
	})
	if err != nil {
		return model.Member{}, err
	}
	return result, nil
}

// CreateInput is a new member. The Admin chooses the first password; the member can be given a
// new one the same way. Only its bcrypt hash is stored.
type CreateInput struct {
	DisplayName string
	Email       string
	Role        model.Role
	Password    string
}

// CreateMember adds a member (the Admin's "Add user"). The checks and the password hashing run
// before the transaction, so no row lock is held while bcrypt works; inside it the actor is
// locked and re-checked as an active Admin (R4), and an email already used by an active member
// (R3) is ErrEmailTaken. A request that fails any rule adds nothing.
func (s *Service) CreateMember(ctx context.Context, actor Actor, in CreateInput) (model.Member, error) {
	if !Can(actor, ActionCreateMember) {
		return model.Member{}, ErrForbidden
	}
	in, err := validateCreate(in)
	if err != nil {
		return model.Member{}, err
	}
	hash, err := s.HashPassword(in.Password)
	if err != nil {
		return model.Member{}, err
	}

	var result model.Member
	err = s.db.InTx(ctx, func(tx *store.Tx) error {
		locked, err := tx.LockActive(ctx, actor.ID)
		if err != nil {
			return err
		}
		if cur, ok := locked[actor.ID]; !ok || cur.Role != model.RoleAdmin {
			return ErrForbidden
		}
		result, err = tx.InsertMember(ctx, in.Email, in.DisplayName, hash, in.Role)
		return mapStoreError(err)
	})
	if err != nil {
		return model.Member{}, err
	}
	return result, nil
}

// DeleteMember is UC7: a soft delete. The marking and the end of the member's sessions happen
// in one transaction, so there is no moment when a deleted member still has a working session.
func (s *Service) DeleteMember(ctx context.Context, actor Actor, id int64) error {
	if !Can(actor, ActionDeleteMember) {
		return ErrForbidden
	}
	if id == actor.ID { // R5: an Admin cannot delete their own account
		return ErrForbidden
	}
	return s.db.InTx(ctx, func(tx *store.Tx) error {
		if _, err := s.lockActorAndTarget(ctx, tx, actor, id); err != nil {
			return err
		}
		if err := tx.SoftDelete(ctx, id, actor.ID); err != nil {
			return mapStoreError(err)
		}
		return mapStoreError(tx.DeleteSessionsOf(ctx, id))
	})
}

// PermanentlyDeleteMember is UC9: it removes a member who is already deleted, for good. It
// cannot be undone. The actor is locked and re-checked as an active Admin (R4), and the member
// must be deleted (R6): an active member is ErrNotFound and is left alone.
func (s *Service) PermanentlyDeleteMember(ctx context.Context, actor Actor, id int64) error {
	if !Can(actor, ActionPermanentDeleteMember) {
		return ErrForbidden
	}
	return s.db.InTx(ctx, func(tx *store.Tx) error {
		locked, err := tx.LockActive(ctx, actor.ID)
		if err != nil {
			return err
		}
		if cur, ok := locked[actor.ID]; !ok || cur.Role != model.RoleAdmin {
			return ErrForbidden
		}
		return mapStoreError(tx.PermanentDelete(ctx, id))
	})
}

// RestoreMember is UC8.
func (s *Service) RestoreMember(ctx context.Context, actor Actor, id int64) (model.Member, error) {
	if !Can(actor, ActionRestoreMember) {
		return model.Member{}, ErrForbidden
	}
	var result model.Member
	err := s.db.InTx(ctx, func(tx *store.Tx) error {
		locked, err := tx.LockActive(ctx, actor.ID)
		if err != nil {
			return err
		}
		if cur, ok := locked[actor.ID]; !ok || cur.Role != model.RoleAdmin {
			return ErrForbidden
		}
		result, err = tx.Restore(ctx, id)
		return mapStoreError(err)
	})
	if err != nil {
		return model.Member{}, err
	}
	return result, nil
}

// lockActorAndTarget locks both rows and re-checks, under the lock, what the request relied on:
// the actor is still an active Admin (R4: the role is read from the database, and a role change
// or a delete by another Admin a moment ago is seen here) and the target is an active member.
func (s *Service) lockActorAndTarget(ctx context.Context, tx *store.Tx, actor Actor, id int64) (model.Member, error) {
	locked, err := tx.LockActive(ctx, actor.ID, id)
	if err != nil {
		return model.Member{}, err
	}
	if cur, ok := locked[actor.ID]; !ok || cur.Role != model.RoleAdmin {
		return model.Member{}, ErrForbidden
	}
	target, ok := locked[id]
	if !ok {
		return model.Member{}, ErrNotFound
	}
	return target, nil
}

func mapStoreError(err error) error {
	switch {
	case errors.Is(err, store.ErrNotFound):
		return ErrNotFound
	case errors.Is(err, store.ErrEmailTaken):
		return ErrEmailTaken
	}
	return err
}
