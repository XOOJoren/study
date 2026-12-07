package service

import (
	"context"
	"errors"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
)

// Member and Admin can check in 
// File attendance_test.go
func TestService_AttendanceCheckInForAnySignedInUser(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	for _, role := range []model.Role{model.RoleMember, model.RoleAdmin} {

		// Create a test user with this role.
		p := e.person("Checker "+string(role), role)

		// Check in as that user. It should work with no error.
		a, err := e.svc.CheckIn(ctx, p.actor)
		if err != nil {
			t.Fatalf("CheckIn as %s: %v", role, err)
		}
		if a.ID == 0 {
			t.Errorf("CheckIn as %s returned ID 0", role)
		}
	}
}

// Anonymous may not check in, a Member may not list, an Admin may.
func TestService_AttendanceRefusals(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	member := e.person("ATT Member", model.RoleMember)
	admin := e.person("ATT Admin", model.RoleAdmin)

	// An empty Actor means "nobody is signed in". Checking in like this
	// should be refused with ErrForbidden.
	if _, err := e.svc.CheckIn(ctx, Actor{}); !errors.Is(err, ErrForbidden) {
		t.Errorf("Member ListAttendance: got %v, want ErrForbidden", err)
	}

	// A regular member asking for the attendance list should be refused.
	if _, err := e.svc.ListAttendance(ctx, member.actor); !errors.Is(err, ErrForbidden) {
		t.Errorf("Member ListAttendance: got %v, want ErrForbidden", err)
	}

	// An admin asking for the same list should succeed with no error.
	if _, err := e.svc.ListAttendance(ctx, admin.actor); err != nil {
		t.Errorf("Admin ListAttendance: %v", err)
	}
}
