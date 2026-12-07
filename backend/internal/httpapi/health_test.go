package httpapi

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeDB struct{ err error }

func (f fakeDB) Ping(context.Context) error { return f.err }

func TestHealth(t *testing.T) {
	tests := []struct {
		name       string
		method     string
		path       string
		db         fakeDB
		wantStatus int
		wantBody   string // empty means "don't check"
	}{
		{"database up", http.MethodGet, "/api/health", fakeDB{}, http.StatusOK, `{"status":"ok","database":"ok"}`},
		{"database down", http.MethodGet, "/api/health", fakeDB{err: errors.New("dial tcp 127.0.0.1:5432: connection refused")}, http.StatusServiceUnavailable, `{"status":"unavailable","database":"unreachable"}`},
		{"wrong method", http.MethodPost, "/api/health", fakeDB{}, http.StatusMethodNotAllowed, ""},
		{"unknown route", http.MethodGet, "/api/nope", fakeDB{}, http.StatusNotFound, ""},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			NewRouter(tt.db, nil).ServeHTTP(rec, httptest.NewRequest(tt.method, tt.path, nil))

			if rec.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d", rec.Code, tt.wantStatus)
			}
			body := strings.TrimSpace(rec.Body.String())
			if tt.wantBody != "" && body != tt.wantBody {
				t.Fatalf("body = %s, want %s", body, tt.wantBody)
			}
			// The connection error must never reach the client (S13).
			if strings.Contains(body, "connection refused") {
				t.Fatalf("body leaks the database error: %s", body)
			}
		})
	}
}
