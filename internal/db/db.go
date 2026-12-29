// SPDX-License-Identifier: Elastic-2.0

// Package db opens the connection pool of PostgreSQL and applies the migrations.
package db

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	ai "github.com/ostendorf-cloud/ai-go"
	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/lock"

	"github.com/ostendorf-cloud/inbox-agent/internal/dbwait"
)

// The directory holds the SQL files. A new one is named YYYYMMDDHHMMSS_name.sql,
// with the time in UTC. Existing files keep their names.
//
//go:embed migrations
var migrationFiles embed.FS

// Option changes how Connect and Migrate reach the database.
type Option func(*dbwait.Wait)

// WithWait makes Connect and Migrate retry the first ping.
func WithWait(w dbwait.Wait) Option { return func(o *dbwait.Wait) { *o = w } }

// Connect opens a pool and checks that the database answers. The URL is a
// secret. pgx hides the password in its errors.
func Connect(ctx context.Context, url string, opts ...Option) (*pgxpool.Pool, error) {
	var wait dbwait.Wait
	for _, o := range opts {
		o(&wait)
	}
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, fmt.Errorf("parse database URL: %w", err)
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("open database pool: %w", err)
	}
	if err := dbwait.For(ctx, pool.Ping, wait); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}
	return pool, nil
}

// Migrate applies every migration that is not applied yet and then imports the accounts once. Two
// processes that migrate at once take turns through an advisory lock. The migrations only add, so
// a server of the previous version keeps working until the import, which refuses to run beside it.
func Migrate(ctx context.Context, url string, logger *slog.Logger, opts ...Option) error {
	var wait dbwait.Wait
	for _, o := range opts {
		o(&wait)
	}
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return fmt.Errorf("parse database URL: %w", err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = "public"
	conn := sql.OpenDB(stdlib.GetConnector(*cfg.ConnConfig))
	defer func() { _ = conn.Close() }()

	if err := dbwait.For(ctx, conn.PingContext, wait); err != nil {
		return fmt.Errorf("ping database: %w", err)
	}

	files, err := fs.Sub(migrationFiles, "migrations")
	if err != nil {
		return fmt.Errorf("open embedded migrations: %w", err)
	}
	// Serialize the migration histories and the import. The base migration grants access to
	// all existing tables, so run it before creating any library tables.
	guard, err := conn.Conn(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = guard.Close() }()
	if _, err = guard.ExecContext(ctx, "SELECT pg_advisory_lock(681403718)"); err != nil {
		return err
	}
	// A database without the first table was never served, so no server can write to it.
	var fresh bool
	if err = guard.QueryRowContext(ctx, "SELECT to_regclass('public.users') IS NULL").Scan(&fresh); err != nil {
		return err
	}
	if err = applyUntil(ctx, conn, files, logger, 20261225195500); err != nil {
		return err
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return err
	}
	defer pool.Close()
	if _, err = guard.ExecContext(ctx, "ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM inbox_agent_app"); err != nil {
		return err
	}
	migrationErr := ai.Migrate(ctx, pool)
	if _, err = guard.ExecContext(context.WithoutCancel(ctx), "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO inbox_agent_app"); err != nil {
		return err
	}
	if migrationErr != nil {
		return migrationErr
	}
	if err = AccountStorage.Migrate(ctx, pool); err != nil {
		return fmt.Errorf("migrate the account storage: %w", err)
	}
	if err = applyMigrations(ctx, conn, files, logger); err != nil {
		return err
	}
	return importAccounts(ctx, pool, fresh, logger)
}

// applyMigrations applies every migration in files that conn does not have yet.
func applyMigrations(ctx context.Context, conn *sql.DB, files fs.FS, logger *slog.Logger) error {
	return applyUntil(ctx, conn, files, logger, 0)
}

func applyUntil(ctx context.Context, conn *sql.DB, files fs.FS, logger *slog.Logger, version int64) error {
	locker, err := lock.NewPostgresSessionLocker()
	if err != nil {
		return fmt.Errorf("create migration lock: %w", err)
	}
	// Branches merge in another order than their versions, so a database can
	// have a higher version than a migration that is new to it.
	provider, err := goose.NewProvider(goose.DialectPostgres, conn, files, goose.WithSessionLocker(locker),
		goose.WithAllowOutofOrder(true))
	if errors.Is(err, goose.ErrNoMigrations) {
		logger.InfoContext(ctx, "migrations done", "applied", 0)
		return nil
	}
	if err != nil {
		return fmt.Errorf("create migration provider: %w", err)
	}
	var results []*goose.MigrationResult
	if version == 0 {
		results, err = provider.Up(ctx)
	} else {
		results, err = provider.UpTo(ctx, version)
	}
	if err != nil {
		return fmt.Errorf("apply migrations: %w", err)
	}
	for _, r := range results {
		logger.InfoContext(ctx, "migration applied", "version", r.Source.Version, "file", r.Source.Path,
			"duration_ms", r.Duration.Milliseconds())
	}
	logger.InfoContext(ctx, "migrations done", "applied", len(results))
	return nil
}
