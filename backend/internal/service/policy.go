package service

import "github.com/XOO-IST/onboarding-exercise/backend/internal/model"

// Action is something a user can ask the service to do to members.
type Action int

const (
	ActionListMembers Action = iota
	ActionListDeletedMembers
	ActionEditMember
	ActionChangeRole
	ActionDeleteMember
	ActionRestoreMember
	ActionPermanentDeleteMember
	ActionCreateMember
	ActionCheckIn
	ActionListAttendance

	// actionCount is not an action: it is the number of actions above. Add every new action
	// before it. TestPolicy_RoleByAction counts up to it and fails for an action that has no
	// row in its table, so a new action cannot be added without deciding who may do it (R4).
	actionCount
)

// Can is the one authorization policy (design memo, section 6). Every use case calls it before
// it does anything else. Today every action on members is for an Admin only; a Member's own
// profile is not an action here, because it only ever reads the signed-in user. An anonymous
// actor and an action this function does not know are refused.
func Can(actor Actor, action Action) bool {
	if actor.Anonymous() {
		return false
	}
	switch action {
	case ActionListMembers, ActionListDeletedMembers, ActionEditMember, ActionChangeRole, ActionDeleteMember, ActionRestoreMember, ActionPermanentDeleteMember, ActionCreateMember:
		return actor.Role == model.RoleAdmin

	case ActionCheckIn:
		return true //any signed in actor

	case ActionListAttendance:
		return actor.Role == model.RoleAdmin
	}
	return false
}
