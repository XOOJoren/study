// Command seed creates the first Admin and Member accounts. Run it once after the migrations:
//
//	cd backend && set -a && . ./.env && set +a && go run ./cmd/seed
//
// Configuration comes from the environment (see backend/.env.example):
//
//	DATABASE_URL           PostgreSQL URL for the member_app role (required)
//	SEED_ADMIN_EMAIL       the Admin's email instead of the example one (optional)
//	SEED_ADMIN_NAME        the Admin's display name, with SEED_ADMIN_EMAIL (optional)
//	SEED_ADMIN_PASSWORD    the Admin's password, 12 to 72 bytes (optional)
//	SEED_MEMBER_PASSWORD   the Member's password, 12 to 72 bytes (optional)
//
// A password that is not given is generated and printed once; only its bcrypt hash is stored.
// An account that already exists is left alone, so running the command again is safe.
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/model"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/seed"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/service"
	"github.com/XOO-IST/onboarding-exercise/backend/internal/store"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		return errors.New("DATABASE_URL is not set (see backend/.env.example)")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db, err := store.Open(ctx, dbURL)
	if err != nil {
		return err
	}
	defer db.Close()

	given := func(a seed.Account) string {
		if a.Role == model.RoleAdmin {
			return os.Getenv("SEED_ADMIN_PASSWORD")
		}
		return os.Getenv("SEED_MEMBER_PASSWORD")
	}
	accounts := seed.Defaults
	if email := os.Getenv("SEED_ADMIN_EMAIL"); email != "" {
		if accounts, err = seed.WithAdmin(accounts, email, os.Getenv("SEED_ADMIN_NAME")); err != nil {
			return err
		}
	}
	results, err := seed.Run(ctx, db, service.New(db), accounts, given)
	for _, r := range results {
		switch {
		case !r.Created:
			fmt.Printf("exists   %-7s %s (left as it is)\n", r.Role, r.Email)
		case r.Password != "":
			fmt.Printf("created  %-7s %s   password: %s   (shown once; only its hash is stored)\n", r.Role, r.Email, r.Password)
		default:
			fmt.Printf("created  %-7s %s   password: from the environment\n", r.Role, r.Email)
		}
	}
	return err
}
