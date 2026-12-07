// Command server runs the Member Portal JSON API.
//
// Configuration comes from the environment (see backend/.env.example):
//
//	DATABASE_URL  PostgreSQL URL for the member_app role (required)
//	PORT          port to listen on (default 8080)
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/XOO-IST/onboarding-exercise/backend/internal/httpapi"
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
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	// Ctrl+C or SIGTERM cancels ctx and starts a graceful shutdown.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db, err := store.Open(ctx, dbURL)
	if err != nil {
		return err
	}
	defer db.Close()

	srv := &http.Server{
		Addr:    ":" + port,
		Handler: httpapi.NewRouter(db, service.New(db)),
		// Without a header timeout a client can hold a connection open forever.
		ReadHeaderTimeout: 5 * time.Second,
	}

	serveErr := make(chan error, 1)
	go func() {
		log.Printf("listening on %s", srv.Addr)
		serveErr <- srv.ListenAndServe()
	}()

	select {
	case err := <-serveErr:
		return err
	case <-ctx.Done():
	}

	log.Print("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(shutdownCtx)
}
