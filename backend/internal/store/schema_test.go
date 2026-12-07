package store

import (
	"context"
	"errors"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// These tests check that the database itself refuses bad data and bad access
// (design memo section 4, db/migrations/0001_users_and_sessions.sql). The Go service
// will validate too; these constraints are the last line of defence behind it.
//
// Every case runs inside a transaction that is always rolled back, so the test
// database stays empty and the cases cannot affect each other.

const (
	insertUser    = `INSERT INTO users (email, display_name, password_hash, role) VALUES ($1, $2, $3, $4)`
	insertSession = `INSERT INTO sessions (id, user_id, csrf_token, created_at, expires_at)
		VALUES ($1, $2, 'csrf', now(), now() + interval '9 hours')`
)

// bcryptHash has the shape of a bcrypt hash. The database only checks the prefix,
// not that the value is a real hash.
var bcryptHash = "$2b$12$" + strings.Repeat("a", 53)

// inTx runs fn in a transaction and always rolls it back. An error inside a
// PostgreSQL transaction aborts the whole transaction, so a case that expects an
// error should end with it.
func inTx(t *testing.T, db *DB, fn func(ctx context.Context, tx pgx.Tx)) {
	t.Helper()
	ctx := context.Background()
	tx, err := db.pool.Begin(ctx)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	fn(ctx, tx)
}

// mustExec fails the test if the statement is refused.
func mustExec(t *testing.T, ctx context.Context, tx pgx.Tx, sql string, args ...any) {
	t.Helper()
	if _, err := tx.Exec(ctx, sql, args...); err != nil {
		t.Fatalf("%s: %v", strings.Fields(sql)[0], err)
	}
}

// mustUserID inserts a valid user and returns its id.
func mustUserID(t *testing.T, ctx context.Context, tx pgx.Tx, email string) int64 {
	t.Helper()
	var id int64
	err := tx.QueryRow(ctx, insertUser+" RETURNING id", email, "Test User", bcryptHash, "member").Scan(&id)
	if err != nil {
		t.Fatalf("insert user %s: %v", email, err)
	}
	return id
}

// wantPgError checks the SQLSTATE and, when name is given, which constraint refused.
// Checking the name proves the right rule fired, not just that something failed.
func wantPgError(t *testing.T, err error, code, name string) {
	t.Helper()
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		t.Fatalf("want SQLSTATE %s %s, got %v", code, name, err)
	}
	if pgErr.Code != code || (name != "" && pgErr.ConstraintName != name) {
		t.Fatalf("want SQLSTATE %s on %q, got %s on %q: %s", code, name, pgErr.Code, pgErr.ConstraintName, pgErr.Message)
	}
}

// Rule R3: an email is unique ignoring case.
func TestUsers_EmailIsUniqueIgnoringCase(t *testing.T) {
	db := openTestDB(t)
	inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
		mustExec(t, ctx, tx, insertUser, "a@primemanpower.jp", "Aiko", bcryptHash, "member")
		mustExec(t, ctx, tx, insertUser, "b@primemanpower.jp", "Ben", bcryptHash, "member") // a different email is fine

		_, err := tx.Exec(ctx, insertUser, "A@PrimeManpower.jp", "Other", bcryptHash, "member")
		wantPgError(t, err, "23505", "users_email_lower_key")
	})
}

func TestUsers_RoleMustBeMemberOrAdmin(t *testing.T) {
	db := openTestDB(t)
	inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
		mustExec(t, ctx, tx, insertUser, "m@primemanpower.jp", "Mia", bcryptHash, "member")
		mustExec(t, ctx, tx, insertUser, "a@primemanpower.jp", "Ade", bcryptHash, "admin")
	})
	for _, role := range []string{"owner", "", "Admin", "member "} {
		t.Run("rejects "+role, func(t *testing.T) {
			inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
				_, err := tx.Exec(ctx, insertUser, "r@primemanpower.jp", "Rae", bcryptHash, role)
				wantPgError(t, err, "23514", "users_role_check")
			})
		})
	}
}

// Abuse case S10: a plain-text password must not be storable by mistake.
func TestUsers_PasswordHashMustBeBcrypt(t *testing.T) {
	db := openTestDB(t)
	for _, prefix := range []string{"$2a$", "$2b$", "$2x$", "$2y$"} {
		t.Run("accepts "+prefix, func(t *testing.T) {
			inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
				mustExec(t, ctx, tx, insertUser, "h@primemanpower.jp", "Hal", prefix+"12$"+strings.Repeat("a", 53), "member")
			})
		})
	}
	rejected := map[string]string{
		"plain text":      "correct horse battery staple",
		"empty":           "",
		"unknown version": "$2c$12$" + strings.Repeat("a", 53),
		"another scheme":  "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA",
		"leading space":   " " + bcryptHash,
	}
	for name, hash := range rejected {
		t.Run("rejects "+name, func(t *testing.T) {
			inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
				_, err := tx.Exec(ctx, insertUser, "h@primemanpower.jp", "Hal", hash, "member")
				wantPgError(t, err, "23514", "users_password_hash_is_bcrypt")
			})
		})
	}
}

// The limit counts characters, not bytes, so 100 Japanese characters are allowed.
func TestUsers_DisplayNameLength(t *testing.T) {
	db := openTestDB(t)
	for name, v := range map[string]string{
		"1 character":            "A",
		"100 characters":         strings.Repeat("a", 100),
		"100 multi-byte letters": strings.Repeat("あ", 100),
	} {
		t.Run("accepts "+name, func(t *testing.T) {
			inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
				mustExec(t, ctx, tx, insertUser, "n@primemanpower.jp", v, bcryptHash, "member")
			})
		})
	}
	for name, v := range map[string]string{
		"empty":                  "",
		"101 characters":         strings.Repeat("a", 101),
		"101 multi-byte letters": strings.Repeat("あ", 101),
	} {
		t.Run("rejects "+name, func(t *testing.T) {
			inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
				_, err := tx.Exec(ctx, insertUser, "n@primemanpower.jp", v, bcryptHash, "member")
				wantPgError(t, err, "23514", "users_display_name_length")
			})
		})
	}
}

// The database has no rule on the email's domain: an address from any domain can be stored
// (the shape of the address is the service's job). Only an empty or padded value is refused,
// see TestUsers_EmailMustBeCleanAndNotEmpty.
func TestUsers_EmailMayBeInAnyDomain(t *testing.T) {
	db := openTestDB(t)
	for _, email := range []string{
		"a@primemanpower.jp", "First.Last+tag@PrimeManpower.JP",
		"a@example.com", "a@gmail.com", "a@sub.primemanpower.jp", "a@evil-primemanpower.jp",
		"a@university.ac.jp", "名前@例え.jp",
	} {
		t.Run("accepts "+email, func(t *testing.T) {
			inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
				mustExec(t, ctx, tx, insertUser, email, "Dom", bcryptHash, "member")
			})
		})
	}
}

// Rule R3 and the review of this table: an empty email, or one with spaces around it, is
// refused. Without it " a@x.jp" and "a@x.jp" were two different values for the unique index.
func TestUsers_EmailMustBeCleanAndNotEmpty(t *testing.T) {
	db := openTestDB(t)
	for name, email := range map[string]string{
		"empty":               "",
		"leading space":       " a@primemanpower.jp",
		"trailing space":      "a@primemanpower.jp ",
		"both":                " a@primemanpower.jp ",
		"leading tab":         "\ta@primemanpower.jp",
		"trailing line break": "a@primemanpower.jp\n",
	} {
		t.Run("rejects "+name, func(t *testing.T) {
			inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
				_, err := tx.Exec(ctx, insertUser, email, "Pad", bcryptHash, "member")
				wantPgError(t, err, "23514", "users_email_clean")
			})
		})
	}
	// The case that mattered for R3: the padded copy of an existing email is refused, not stored beside it.
	inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
		mustExec(t, ctx, tx, insertUser, "pad@primemanpower.jp", "Pad", bcryptHash, "member")
		_, err := tx.Exec(ctx, insertUser, " pad@primemanpower.jp ", "Pad Two", bcryptHash, "member")
		wantPgError(t, err, "23514", "users_email_clean")
	})
}

// A name that is only whitespace is refused (users_display_name_not_blank); the character count
// alone let "   " through. An empty name is still refused by the older users_display_name_length.
func TestUsers_DisplayNameMustNotBeBlank(t *testing.T) {
	db := openTestDB(t)
	for name, v := range map[string]string{
		"three spaces":     "   ",
		"a tab":            "\t",
		"line breaks":      "\n\r\n",
		"mixed whitespace": " \t \n ",
	} {
		t.Run("rejects "+name, func(t *testing.T) {
			inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
				_, err := tx.Exec(ctx, insertUser, "blank@primemanpower.jp", v, bcryptHash, "member")
				wantPgError(t, err, "23514", "users_display_name_not_blank")
			})
		})
	}
	inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
		mustExec(t, ctx, tx, insertUser, "named@primemanpower.jp", " A ", bcryptHash, "member") // padding around a real name is the service's job to trim
	})
}

func TestUsers_RequiredColumns(t *testing.T) {
	db := openTestDB(t)
	columns := []string{"email", "display_name", "password_hash", "role"}
	for i, column := range columns {
		t.Run(column, func(t *testing.T) {
			args := []any{"req@primemanpower.jp", "Req", bcryptHash, "member"}
			args[i] = nil
			inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
				_, err := tx.Exec(ctx, insertUser, args...)
				var pgErr *pgconn.PgError
				if !errors.As(err, &pgErr) || pgErr.Code != "23502" || pgErr.ColumnName != column {
					t.Fatalf("want not_null_violation (23502) on %q, got %v", column, err)
				}
			})
		})
	}
}

// updated_at is the database's job (trigger users_set_updated_at): any update moves it
// to now(), and a caller cannot set it to something else.
func TestUsers_UpdatedAtFollowsEveryUpdate(t *testing.T) {
	db := openTestDB(t)
	inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
		var id int64
		err := tx.QueryRow(ctx, `INSERT INTO users (email, display_name, password_hash, role, created_at, updated_at)
			VALUES ('u@primemanpower.jp', 'Old', $1, 'member', '2020-01-01', '2020-01-01') RETURNING id`, bcryptHash).Scan(&id)
		if err != nil {
			t.Fatalf("insert user: %v", err)
		}

		// Try to force an old value in the same statement as the change.
		mustExec(t, ctx, tx, `UPDATE users SET display_name = 'New', updated_at = '2021-01-01' WHERE id = $1`, id)

		var moved, createdKept bool
		err = tx.QueryRow(ctx, `SELECT updated_at = now(), created_at = '2020-01-01' FROM users WHERE id = $1`, id).Scan(&moved, &createdKept)
		if err != nil {
			t.Fatalf("select: %v", err)
		}
		if !moved {
			t.Error("updated_at was not set to now() by the update")
		}
		if !createdKept {
			t.Error("created_at changed on update; it must not")
		}
	})
}

func TestSessions_MustBelongToAUser(t *testing.T) {
	db := openTestDB(t)
	inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
		mustExec(t, ctx, tx, insertSession, "belongs", mustUserID(t, ctx, tx, "s@primemanpower.jp"))

		_, err := tx.Exec(ctx, insertSession, "orphan", int64(-1)) // no user has id -1
		wantPgError(t, err, "23503", "sessions_user_id_fkey")
	})
}

func TestSessions_DeletedWithTheirUser(t *testing.T) {
	db := openTestDB(t)
	inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
		leaving := mustUserID(t, ctx, tx, "leaving@primemanpower.jp")
		staying := mustUserID(t, ctx, tx, "staying@primemanpower.jp")
		mustExec(t, ctx, tx, insertSession, "leaving-1", leaving)
		mustExec(t, ctx, tx, insertSession, "leaving-2", leaving)
		mustExec(t, ctx, tx, insertSession, "staying-1", staying)

		mustExec(t, ctx, tx, `DELETE FROM users WHERE id = $1`, leaving)

		var gone, kept int
		err := tx.QueryRow(ctx, `SELECT
			count(*) FILTER (WHERE user_id = $1),
			count(*) FILTER (WHERE user_id = $2) FROM sessions`, leaving, staying).Scan(&gone, &kept)
		if err != nil {
			t.Fatalf("count sessions: %v", err)
		}
		if gone != 0 || kept != 1 {
			t.Fatalf("after deleting one user: their sessions = %d (want 0), the other user's = %d (want 1)", gone, kept)
		}
	})
}

func TestSessions_IDIsUnique(t *testing.T) {
	db := openTestDB(t)
	inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
		id := mustUserID(t, ctx, tx, "dup@primemanpower.jp")
		mustExec(t, ctx, tx, insertSession, "same-id", id)

		_, err := tx.Exec(ctx, insertSession, "same-id", id)
		wantPgError(t, err, "23505", "sessions_pkey")
	})
}

// The server connects as member_app: ordinary row work is allowed, everything else
// is refused (abuse case S15). Each refusal runs in its own transaction because a
// refused statement aborts the one it is in.
func TestAppRoleRowAccessOnly(t *testing.T) {
	db := openTestDB(t)
	inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
		var who string
		if err := tx.QueryRow(ctx, `SELECT current_user`).Scan(&who); err != nil || who != "member_app" {
			t.Fatalf("TEST_DATABASE_URL must connect as member_app, got %q (%v)", who, err)
		}
	})

	t.Run("row work is allowed", func(t *testing.T) {
		inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
			id := mustUserID(t, ctx, tx, "app@primemanpower.jp") // INSERT, and the identity column works
			mustExec(t, ctx, tx, insertSession, "app-session", id)
			mustExec(t, ctx, tx, `SELECT email FROM users WHERE id = $1`, id)
			mustExec(t, ctx, tx, `SELECT id FROM sessions WHERE user_id = $1`, id)
			mustExec(t, ctx, tx, `UPDATE users SET display_name = 'Renamed' WHERE id = $1`, id) // fires the trigger
			mustExec(t, ctx, tx, `UPDATE sessions SET csrf_token = 'rotated' WHERE user_id = $1`, id)
			mustExec(t, ctx, tx, `DELETE FROM sessions WHERE user_id = $1`, id)
			mustExec(t, ctx, tx, `DELETE FROM users WHERE id = $1`, id)
		})
	})

	refused := map[string]string{
		"TRUNCATE users":            `TRUNCATE users`,
		"TRUNCATE sessions":         `TRUNCATE sessions`,
		"ALTER users":               `ALTER TABLE users ADD COLUMN probe int`,
		"DROP sessions":             `DROP TABLE sessions`,
		"DROP users":                `DROP TABLE users`,
		"CREATE TABLE":              `CREATE TABLE probe (id int)`,
		"read schema_migrations":    `SELECT * FROM schema_migrations`,
		"write schema_migrations":   `DELETE FROM schema_migrations`,
		"disable the users trigger": `ALTER TABLE users DISABLE TRIGGER users_set_updated_at`,
	}
	for name, sql := range refused {
		t.Run("refuses "+name, func(t *testing.T) {
			inTx(t, db, func(ctx context.Context, tx pgx.Tx) {
				_, err := tx.Exec(ctx, sql)
				wantPgError(t, err, "42501", "") // insufficient_privilege
			})
		})
	}
}

// Applying the migrations twice must change nothing: the second run applies no file
// and every file is recorded once. This runs the real db/migrate.sh against the test
// database, so it needs Docker and the database from db/compose.yaml.
func TestMigrationIsAppliedOnce(t *testing.T) {
	openTestDB(t) // skips without TEST_DATABASE_URL
	if _, err := exec.LookPath("docker"); err != nil {
		t.Skip("docker not found; the migration runner needs it")
	}
	root := filepath.Join("..", "..", "..")
	script := filepath.Join(root, "db", "migrate.sh")
	files, err := filepath.Glob(filepath.Join(root, "db", "migrations", "*.sql"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no migration files found (%v)", err)
	}

	for run := 1; run <= 2; run++ {
		out, err := exec.Command("sh", script, "member_portal_test").CombinedOutput()
		if err != nil {
			t.Fatalf("migrate.sh run %d: %v\n%s", run, err, out)
		}
		if run == 2 && strings.Contains(string(out), "applying") {
			t.Fatalf("the second run applied a migration again:\n%s", out)
		}
	}

	// The app role cannot read schema_migrations, so ask as the migrator, inside the container.
	out, err := exec.Command("docker", "compose", "-f", filepath.Join(root, "db", "compose.yaml"),
		"exec", "-T", "postgres", "psql", "-U", "member_migrator", "-d", "member_portal_test",
		"-tA", "-c", "SELECT count(*) FROM schema_migrations").CombinedOutput()
	if err != nil {
		t.Fatalf("count schema_migrations: %v\n%s", err, out)
	}
	if got, want := strings.TrimSpace(string(out)), len(files); got != strconv.Itoa(want) {
		t.Fatalf("schema_migrations has %s rows for %d migration files", got, want)
	}
}
