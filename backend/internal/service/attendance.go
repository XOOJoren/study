package service

import (
	"context"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
)

func (s *Service) CheckIn(ctx context.Context, actor Actor) (model.Attendance, error) {

	if !Can(actor, ActionCheckIn) {
		return model.Attendance{}, ErrForbidden
	}
	return s.db.CheckIn(ctx, actor.ID)
}

// ListAttendance returns every check-in, newest first, for the Admin's table. Admin only.
func (s *Service) ListAttendance(ctx context.Context, actor Actor) ([]model.Attendance, error) {
	if !Can(actor, ActionListAttendance) {
		return nil, ErrForbidden
	}
	return s.db.ListAttendance(ctx)
}
