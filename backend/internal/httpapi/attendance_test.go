package httpapi

import (
	"encoding/json"
	"testing"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
)

// A signed-in Member checks in: 201 and the new row, with the keys the page will read.

func TestAttendance_CheckInCreatesARow(t *testing.T) {
	e := newAPIEnv(t)
	member := e.person("Att Member", model.RoleMember)

	rec := e.act("POST", "/api/attendance/check-in", "", member) // Sends the person csrf
	status(t, rec, 201)
	row := object(t, rec)
	if id, _ := row["id"].(float64); id == 0 { // JSON num decodes as float64
		t.Errorf("the reply has no id: %v", row)
	}
	if at, _ := row["checkInAt"].(string); at == "" {
		t.Errorf("the reply has no checkInAt: %v", row)
	}
}

func TestAttendance_CheckInNeedsASessionAndToken(t *testing.T) {
	e := newAPIEnv(t)
	member := e.person("Att Token Member", model.RoleMember)

	status(t, e.do("POST", "/api/attendance/check-in", "", nil, ""), 401)
	status(t, e.do("POST", "/api/attendance/check-in", "", &member, ""), 403)
}

//Tests who is allowed to see the list
func TestAttendance_ListIsAdminOnly(t *testing.T) {
	e := newAPIEnv(t) //fresh fake copy of api

	//create two new users 
	member := e.person("Att List Member", model.RoleMember)
	admin := e.person("Att List Admin", model.RoleAdmin)

	//The test makes the created member checks in to record
	status(t, e.act("POST", "/api/attendance/check-in", "", member), 201)

	// Someone with no login at all asks for the list. They should get 401
	rec := e.do("GET", "/api/attendance", "", &member, "") 
	status(t, rec, 403)
	refusedBody(t, rec)
	status(t, e.do("GET", "/api/attendance", "", nil, ""), 401)

	// Now the admin asks for the list. This should work (200 = OK).
	rec = e.do("GET", "/api/attendance", "", &admin, "")
	status(t, rec, 200)
	var rows []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &rows); err != nil {
		t.Fatalf("the list is not a json array: %v", err)
	}

	found := false
	for _, r := range rows {
		if r["displayName"] == member.user.DisplayName {
			found = true
			if r["checkOutAt"] != nil {
				t.Errorf("checkOutAt = %v, want null", r["checkOutAt"])
			}
		}
	} //Doesn't contain the members record or the admin list doesn't have data
	if !found {
		t.Errorf("the list does not contain %s's check-in", member.user.DisplayName)
	}
}
