package store

import (
	"context"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
)

// Test checks that a member can check in and the database works and records the 
// Check In of the member
func TestStore_CheckIn(t *testing.T) {
	db, f := openFixture(t) //open fixture is on members_test.go

	u := f.User(t, "checkin", model.RoleMember) //creates a dummy user with a member role

	// Checks in the user and would record the check in
	a, err := db.CheckIn(context.Background(), u.ID)
	if err != nil {
		t.Fatalf("CheckIn: %v", err)
	}

	//Database creates the new record
	if a.ID == 0 {
		t.Errorf("CheckIn returned ID 0, want a generated id")
	}

	// Check in time set by the database
	if a.CheckInAt.IsZero() {
		t.Errorf("CheckIn returned a zero CheckInAt, want the database time")
	}
}
