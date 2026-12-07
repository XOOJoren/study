package store

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

// These tests need the database from db/compose.yaml. Without TEST_DATABASE_URL
// they are skipped, so `go test ./...` still works on a machine with no database.
func openTestDB(t *testing.T) *DB {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set; start db/compose.yaml to run the database tests")
	}
	db, err := Open(context.Background(), url)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(db.Close)
	return db
}

func TestOpenAndPing(t *testing.T) {
	db := openTestDB(t)
	if err := db.Ping(context.Background()); err != nil {
		t.Fatalf("Ping: %v", err)
	}
}

func TestOpenRejectsWrongPassword(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	cfg, err := pgconn.ParseConfig(os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatalf("ParseConfig: %v", err)
	}
	url := fmt.Sprintf("postgres://%s:wrong-password@%s:%d/%s?sslmode=disable", cfg.User, cfg.Host, cfg.Port, cfg.Database)
	if db, err := Open(context.Background(), url); err == nil {
		db.Close()
		t.Fatal("Open succeeded with a wrong password")
	}
}

// The server connects as member_app, which may read and write rows but must not
// change the schema (design memo, section 4; abuse case S15).
func TestAppRoleCannotCreateTables(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()

	_, err := db.pool.Exec(ctx, "CREATE TABLE scaffold_probe (id int)")
	if err == nil {
		_, _ = db.pool.Exec(ctx, "DROP TABLE scaffold_probe")
		t.Fatal("member_app created a table; it must only read and write rows")
	}
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "42501" { // insufficient_privilege
		t.Fatalf("want insufficient_privilege (42501), got %v", err)
	}
}
