package httpapi

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/service"
)

// maxBodyBytes keeps a request body small; an edit is a few short fields.
const maxBodyBytes = 1 << 16

// me answers GET /api/me (UC3): the signed-in user and the CSRF token for this session.
func (a *api) me(w http.ResponseWriter, _ *http.Request, actor service.Actor) {
	writeJSON(w, http.StatusOK, actor.Me)
}

// listMembers answers GET /api/members (UC4) and GET /api/members?status=deleted (UC7, UC8).
func (a *api) listMembers(w http.ResponseWriter, r *http.Request, actor service.Actor) {
	var deleted bool
	switch r.URL.Query().Get("status") {
	case "", "active":
	case "deleted":
		deleted = true
	default:
		badRequest(w, "The status must be active or deleted.")
		return
	}
	members, err := a.app.ListMembers(r.Context(), actor, deleted)
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, members)
}

// createBody is the whole set of fields a new member may be sent with; any other field is a 400.
type createBody struct {
	DisplayName string     `json:"displayName"`
	Email       string     `json:"email"`
	Role        model.Role `json:"role"`
	Password    string     `json:"password"`
}

// createMember answers POST /api/members: 201 with the new member (never the hash).
func (a *api) createMember(w http.ResponseWriter, r *http.Request, actor service.Actor) {
	var body createBody
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&body); err != nil || dec.Decode(&struct{}{}) != io.EOF {
		badRequest(w, "The request body is not valid.")
		return
	}
	member, err := a.app.CreateMember(r.Context(), actor, service.CreateInput{
		DisplayName: body.DisplayName, Email: body.Email, Role: body.Role, Password: body.Password,
	})
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, member)
}

// updateBody is the whole set of fields a client may send. The decoder refuses any other, so
// password_hash, id or created_at in the body is a 400, never a silent write (S8).
type updateBody struct {
	DisplayName *string     `json:"displayName"`
	Email       *string     `json:"email"`
	Role        *model.Role `json:"role"`
}

// updateMember answers PATCH /api/members/{id} (UC5, UC6).
func (a *api) updateMember(w http.ResponseWriter, r *http.Request, actor service.Actor) {
	id, ok := memberID(w, r)
	if !ok {
		return
	}
	var body updateBody
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&body); err != nil || dec.Decode(&struct{}{}) != io.EOF {
		badRequest(w, "The request body is not valid.")
		return
	}
	member, err := a.app.UpdateMember(r.Context(), actor, id, service.UpdateInput{
		DisplayName: body.DisplayName, Email: body.Email, Role: body.Role,
	})
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, member)
}

// deleteMember answers DELETE /api/members/{id} (UC7).
func (a *api) deleteMember(w http.ResponseWriter, r *http.Request, actor service.Actor) {
	id, ok := memberID(w, r)
	if !ok {
		return
	}
	if err := a.app.DeleteMember(r.Context(), actor, id); err != nil {
		fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// restoreMember answers POST /api/members/{id}/restore (UC8).
func (a *api) restoreMember(w http.ResponseWriter, r *http.Request, actor service.Actor) {
	id, ok := memberID(w, r)
	if !ok {
		return
	}
	member, err := a.app.RestoreMember(r.Context(), actor, id)
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, member)
}

// permanentlyDeleteMember answers DELETE /api/members/{id}/permanent (UC9).
func (a *api) permanentlyDeleteMember(w http.ResponseWriter, r *http.Request, actor service.Actor) {
	id, ok := memberID(w, r)
	if !ok {
		return
	}
	if err := a.app.PermanentlyDeleteMember(r.Context(), actor, id); err != nil {
		fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// memberID reads {id} from the path. A value that is not a positive whole number is a 400.
func memberID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		badRequest(w, "The member id must be a positive number.")
		return 0, false
	}
	return id, true
}
