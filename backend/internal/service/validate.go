package service

import (
	"regexp"
	"strings"
	"unicode/utf8"
)

const (
	maxDisplayNameLength = 100 // characters, the same limit the database enforces
	maxEmailLength       = 254
	maxEmailLocalLength  = 64
)

// A plain shape check: one @, something on both sides, a dot in the domain, no spaces. The
// browser checks too, but only this one counts (the screen is a convenience).
var emailShape = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)

const (
	minPasswordLength = 12 // bytes; the same floor the seed command uses
)

// validateCreate checks a new member's fields: all four are required. The display name is
// trimmed; the email is kept as typed. The password is only checked for length and encoding here:
// it is never trimmed or changed, and never put in an error message.
func validateCreate(in CreateInput) (CreateInput, error) {
	checked, err := validate(UpdateInput{DisplayName: &in.DisplayName, Email: &in.Email, Role: &in.Role})
	if err != nil {
		return in, err
	}
	in.DisplayName = *checked.DisplayName
	if !utf8.ValidString(in.Password) || len(in.Password) < minPasswordLength || len(in.Password) > maxPasswordBytes {
		return in, &ValidationError{Field: "password", Message: "Password must be 12 to 72 characters."}
	}
	return in, nil
}

// validate checks every field that is present and returns the input with the display name
// trimmed. The email is kept as typed; it is compared ignoring case by the database.
func validate(in UpdateInput) (UpdateInput, error) {
	if in.DisplayName == nil && in.Email == nil && in.Role == nil {
		return in, &ValidationError{Message: "Provide at least one of displayName, email or role."}
	}
	if in.DisplayName != nil {
		name := strings.TrimSpace(*in.DisplayName)
		if n := utf8.RuneCountInString(name); n < 1 || n > maxDisplayNameLength {
			return in, &ValidationError{Field: "displayName", Message: "Display name must be 1 to 100 characters."}
		}
		in.DisplayName = &name
	}
	if in.Email != nil {
		email := *in.Email
		local, _, _ := strings.Cut(email, "@")
		if len(email) > maxEmailLength || len(local) > maxEmailLocalLength || !emailShape.MatchString(email) {
			return in, &ValidationError{Field: "email", Message: "Enter a valid email address."}
		}
	}
	if in.Role != nil && !in.Role.Valid() {
		return in, &ValidationError{Field: "role", Message: "Role must be member or admin."}
	}
	return in, nil
}
