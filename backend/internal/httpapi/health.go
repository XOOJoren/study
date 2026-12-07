package httpapi

import (
	"context"
	"log"
	"net/http"
	"time"
)

type healthResponse struct {
	Status   string `json:"status"`
	Database string `json:"database"`
}

// health answers GET /api/health. It is set-up plumbing, not a use case: it lets
// the frontend, a person with curl, or a test confirm that the API and the
// database are both up.
func health(db Pinger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()

		if err := db.Ping(ctx); err != nil {
			// The detail goes to the server log only; the client gets a generic
			// body (design memo, abuse case S13).
			log.Printf("health: database ping failed: %v", err)
			writeJSON(w, http.StatusServiceUnavailable, healthResponse{Status: "unavailable", Database: "unreachable"})
			return
		}
		writeJSON(w, http.StatusOK, healthResponse{Status: "ok", Database: "ok"})
	}
}
