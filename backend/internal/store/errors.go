package store

import "errors"

var (
	// ErrNotFound means no active row matched. A deleted member counts as not found for every
	// query except Restore, which is the one that looks for deleted rows (issue #12).
	ErrNotFound = errors.New("store: not found")
	// ErrEmailTaken means another active member already uses the email (rule R3).
	ErrEmailTaken = errors.New("store: email already used by an active member")
)
