package httpapi

import (
	"net/http"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/service"
)

// CheckIn answers POST
func (a *api) checkIn(w http.ResponseWriter, r *http.Request, actor service.Actor) {
	row, err := a.app.CheckIn(r.Context(), actor)
	if err != nil {

		//Fail turns ErrForbidden into 403 and anything
		fail(w, r, err)
		return
	}

	//201 was return because a row was a created
	writeJSON(w, http.StatusCreated, row)

}

func (a *api) listAttendance(w http.ResponseWriter, r *http.Request, actor service.Actor) {
	rows, err := a.app.ListAttendance(r.Context(), actor)
	if err != nil {
		fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, rows)
}
